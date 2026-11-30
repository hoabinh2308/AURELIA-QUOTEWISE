import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';
import { parseLocaleNumber } from '@/lib/parse-locale-number';

export interface BulkQuoteDraft {
  rowIndex: number;
  batch_id: string | null;
  supplier_name: string;
  quoted_item_name: string | null;
  quoted_unit: string | null;
  currency: string;
  unit_price: number | null;
  moq: number | null;
  shipping_fee: number | null;
  vat_percent: number | null;
  deposit_percent: number | null;
  user_notes: string | null;
  warnings: string[];
}

export interface BulkSettlementDraft {
  rowIndex: number;
  batch_id: string;
  order_ref: string;
  platform_name: string | null;
  sold_qty: number | null;
  customer_paid_amount: number | null;
  platform_subsidy_amount: number | null;
  settlement_amount: number | null;
  commission_setting_percent: number | null;
  commission_displayed_percent: number | null;
  commission_actual_amount: number | null;
  ads_cost_amount: number | null;
  external_ads_cost_amount: number | null;
  refund_amount: number | null;
  packaging_cost_amount: number | null;
  other_selling_cost_amount: number | null;
  settlement_status: 'pending_settlement' | 'settled' | 'refunded';
  source_ref: string | null;
}

function normKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function getField(row: Record<string, string>, aliases: string[]): string {
  const byNorm = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    byNorm.set(normKey(k), (v ?? '').trim());
  }
  for (const a of aliases) {
    const hit = byNorm.get(normKey(a));
    if (hit !== undefined && hit !== '') return hit;
  }
  return '';
}

function parseOptionalNonNeg(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,\s-]/g, '');
  const num = parseLocaleNumber(cleaned);
  return num !== null && num >= 0 ? num : null;
}

/**
 * Ánh xạ từng dòng bảng tính báo giá nhiều mã hàng, che SĐT/Email/STK trước khi lưu
 * và giữ null cho ô thiếu (không điền 0).
 */
export function mapRowsToBulkQuoteDrafts(input: {
  rows: ReadonlyArray<Record<string, string>>;
  batchId: string | null;
  defaultCurrency?: string;
}): {
  validDrafts: BulkQuoteDraft[];
  skippedRows: Array<{ rowIndex: number; reason: string }>;
} {
  const validDrafts: BulkQuoteDraft[] = [];
  const skippedRows: Array<{ rowIndex: number; reason: string }> = [];

  input.rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const rawSupplier = getField(row, [
      'nha_cung_cap',
      'supplier',
      'supplier_name',
      'xuong',
      'ben_ban',
    ]);
    const rawItem = getField(row, [
      'mat_hang',
      'ten_hang',
      'ma_hang',
      'sku',
      'quoted_item_name',
      'product_name',
    ]);

    if (!rawSupplier && !rawItem) {
      skippedRows.push({
        rowIndex: rowNumber,
        reason: 'Dòng trống cả tên nhà cung cấp và tên mặt hàng.',
      });
      return;
    }

    const sanitizedSupplier = sanitizePIIBeforeAI(rawSupplier || 'Chưa rõ NCC').sanitizedText;
    const sanitizedItem = rawItem ? sanitizePIIBeforeAI(rawItem).sanitizedText : null;
    const rawUnit = getField(row, ['don_vi_tinh', 'dvt', 'quoted_unit', 'unit']);
    const rawCurrency = getField(row, ['tien_te', 'currency', 'loai_tien']);
    const unitPrice = parseOptionalNonNeg(
      getField(row, ['don_gia', 'gia_nhap', 'unit_price', 'price'])
    );
    const rawMoq = parseOptionalNonNeg(getField(row, ['moq', 'so_luong_toi_thieu']));
    const shippingFee = parseOptionalNonNeg(getField(row, ['cuoc', 'phi_giao', 'shipping_fee']));
    const vatPercent = parseOptionalNonNeg(getField(row, ['vat', 'vat_percent', 'thue_vat']));
    const depositPercent = parseOptionalNonNeg(
      getField(row, ['coc', 'coc_percent', 'deposit_percent', 'ty_le_coc'])
    );
    const rawNotes = getField(row, ['ghi_chu', 'notes', 'user_notes']);
    const sanitizedNotes = rawNotes ? sanitizePIIBeforeAI(rawNotes).sanitizedText : null;

    const warnings: string[] = [];
    if (!rawSupplier) warnings.push('Thiếu tên nhà cung cấp');
    if (unitPrice === null) warnings.push('Thiếu đơn giá (để trống, không điền 0)');

    validDrafts.push({
      rowIndex: rowNumber,
      batch_id: input.batchId,
      supplier_name: sanitizedSupplier,
      quoted_item_name: sanitizedItem,
      quoted_unit: rawUnit || null,
      currency: (rawCurrency || input.defaultCurrency || 'VND').toUpperCase(),
      unit_price: unitPrice,
      moq: rawMoq !== null && rawMoq >= 1 ? Math.round(rawMoq) : null,
      shipping_fee: shippingFee,
      vat_percent: vatPercent,
      deposit_percent: depositPercent,
      user_notes: sanitizedNotes,
      warnings,
    });
  });

  return { validDrafts, skippedRows };
}

/**
 * Ánh xạ file sao kê quyết toán (.xlsx/.csv) thành bản ghi `sales_settlements`,
 * tách 3 trường hoa hồng, chặn trùng mã đơn và giữ trạng thái 'Chờ quyết toán' khi thiếu tiền quyết toán.
 */
export function mapRowsToSalesSettlementDrafts(input: {
  rows: ReadonlyArray<Record<string, string>>;
  batchId: string;
  existingOrderRefs?: ReadonlyArray<string>;
  defaultSourceRef?: string;
}): {
  validDrafts: BulkSettlementDraft[];
  skippedDuplicates: string[];
  skippedInvalid: Array<{ rowIndex: number; reason: string }>;
} {
  const seenRefs = new Set((input.existingOrderRefs ?? []).map((r) => r.trim().toLowerCase()));
  const validDrafts: BulkSettlementDraft[] = [];
  const skippedDuplicates: string[] = [];
  const skippedInvalid: Array<{ rowIndex: number; reason: string }> = [];

  input.rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const rawOrderRef = getField(row, ['order_ref', 'ma_don', 'ma_don_hang', 'order_id']);
    const orderRef = sanitizePIIBeforeAI(rawOrderRef).sanitizedText.trim();

    if (!orderRef) {
      skippedInvalid.push({ rowIndex: rowNumber, reason: 'Thiếu mã đơn hàng (order_ref).' });
      return;
    }

    const normRef = orderRef.toLowerCase();
    if (seenRefs.has(normRef)) {
      skippedDuplicates.push(orderRef);
      return;
    }
    seenRefs.add(normRef);

    const platformRaw = getField(row, ['platform_name', 'san', 'kenh_ban']);
    const soldQtyRaw = parseOptionalNonNeg(getField(row, ['sold_qty', 'so_luong']));
    const customerPaid = parseOptionalNonNeg(
      getField(row, ['customer_paid_amount', 'khach_tra', 'tien_khach_tra'])
    );
    const subsidy = parseOptionalNonNeg(
      getField(row, ['platform_subsidy_amount', 'tro_gia', 'nen_tang_tai_tro'])
    );
    const settlement = parseOptionalNonNeg(
      getField(row, ['settlement_amount', 'tien_quyet_toan', 'quyet_toan'])
    );
    const commSetting = parseOptionalNonNeg(
      getField(row, ['commission_setting_percent', 'hoa_hong_cai'])
    );
    const commDisplayed = parseOptionalNonNeg(
      getField(row, ['commission_displayed_percent', 'hoa_hong_hien_thi'])
    );
    const commActual = parseOptionalNonNeg(
      getField(row, ['commission_actual_amount', 'hoa_hong_thuc_tru'])
    );
    const adsCost = parseOptionalNonNeg(
      getField(row, ['ads_cost_amount', 'quang_cao_san', 'phi_quang_cao'])
    );
    const externalAds = parseOptionalNonNeg(
      getField(row, ['external_ads_cost_amount', 'quang_cao_ngoai_san'])
    );
    const refund = parseOptionalNonNeg(
      getField(row, ['refund_amount', 'hoan_hang', 'tien_hoan'])
    );
    const packaging = parseOptionalNonNeg(
      getField(row, ['packaging_cost_amount', 'bao_bi', 'dong_goi'])
    );
    const otherSelling = parseOptionalNonNeg(
      getField(row, ['other_selling_cost_amount', 'chi_phi_ban_khac'])
    );
    const rowSrc = getField(row, ['source_ref', 'nguon']);

    const settlementStatus: BulkSettlementDraft['settlement_status'] =
      refund !== null && refund > 0 && settlement === null
        ? 'refunded'
        : settlement !== null
          ? 'settled'
          : 'pending_settlement';

    validDrafts.push({
      rowIndex: rowNumber,
      batch_id: input.batchId,
      order_ref: orderRef,
      platform_name: platformRaw ? sanitizePIIBeforeAI(platformRaw).sanitizedText : null,
      sold_qty: soldQtyRaw !== null && soldQtyRaw > 0 ? Math.round(soldQtyRaw) : null,
      customer_paid_amount: customerPaid,
      platform_subsidy_amount: subsidy,
      settlement_amount: settlement,
      commission_setting_percent: commSetting,
      commission_displayed_percent: commDisplayed,
      commission_actual_amount: commActual,
      ads_cost_amount: adsCost,
      external_ads_cost_amount: externalAds,
      refund_amount: refund,
      packaging_cost_amount: packaging,
      other_selling_cost_amount: otherSelling,
      settlement_status: settlementStatus,
      source_ref: rowSrc
        ? sanitizePIIBeforeAI(rowSrc).sanitizedText
        : input.defaultSourceRef ?? null,
    });
  });

  return { validDrafts, skippedDuplicates, skippedInvalid };
}
