import type { FieldProvenanceEntry, FieldProvenanceMap } from '@/types/database';
import { checkAbnormalFxRate, parseLocaleNumber } from '@/lib/parse-locale-number';

export interface ProvenanceQueueItem {
  field: string;
  entry: FieldProvenanceEntry;
  isBlockingCost: boolean;
  synthetic?: boolean;
}

export interface CostBlockingCheckForm {
  currency: string;
  unit_price: string;
  moq: string;
  fx_rate: string;
  shipping_status: 'confirmed' | 'unconfirmed' | 'included';
  shipping_fee: string;
  vat_status: 'confirmed' | 'unconfirmed' | 'included';
  vat_percent: string;
}

export interface BlockingCostFieldWarning {
  field: string;
  label: string;
  reason: 'missing' | 'unconfirmed_inferred' | 'abnormal_unconfirmed';
}

const parseNum = (v: string): number | null => parseLocaleNumber(v);

/**
 * Tự động chấp nhận các trường 'Có ghi rõ' (direct).
 * Giữ nguyên confirmed_by_user = false cho 'AI ước lượng' (inferred) nếu chưa được người dùng xác nhận từng mục.
 */
export function autoAcceptDirectProvenance(
  map: FieldProvenanceMap | undefined | null
): FieldProvenanceMap {
  if (!map) return {};
  const next: FieldProvenanceMap = {};
  for (const [key, entry] of Object.entries(map)) {
    next[key] = {
      source_ref: entry.source_ref ?? null,
      certainty: entry.certainty,
      confirmed_by_user:
        entry.certainty === 'direct' ? true : entry.confirmed_by_user === true,
    };
  }
  return next;
}

/**
 * Chuẩn hóa provenance khi lưu:
 * - 'direct' luôn được chấp nhận (confirmed_by_user = true).
 * - 'inferred' TUYỆT ĐỐI không tự xác nhận khi bấm Lưu/Lưu tạm; chỉ true khi người dùng đã xác nhận từng mục.
 */
export function buildPersistedProvenance(map: FieldProvenanceMap): {
  sourceRefRecord: Record<string, string | null>;
  persistedProvenance: FieldProvenanceMap;
  hasUnconfirmedInferred: boolean;
} {
  const sourceRefRecord: Record<string, string | null> = {};
  const persistedProvenance: FieldProvenanceMap = {};
  let hasUnconfirmedInferred = false;

  for (const [fKey, entry] of Object.entries(map)) {
    const confirmed =
      entry.certainty === 'direct' ? true : entry.confirmed_by_user === true;
    sourceRefRecord[fKey] = entry.source_ref ?? null;
    persistedProvenance[fKey] = {
      source_ref: entry.source_ref ?? null,
      certainty: entry.certainty,
      confirmed_by_user: confirmed,
    };
    if (entry.certainty === 'inferred' && !confirmed) {
      hasUnconfirmedInferred = true;
    }
  }

  return { sourceRefRecord, persistedProvenance, hasUnconfirmedInferred };
}

/**
 * Các trường chặn bộ tính giá vốn: đơn giá, MOQ/số lượng, tiền tệ + tỷ giá (khi ngoại tệ), phí giao hàng, VAT.
 */
export function isCostEngineBlockingField(fieldKey: string, currency: string): boolean {
  const norm = fieldKey.trim().toLowerCase();
  if (
    norm === 'unit_price' ||
    norm === 'moq' ||
    norm === 'currency' ||
    norm === 'shipping_fee' ||
    norm === 'shipping_status' ||
    norm === 'vat_percent' ||
    norm === 'vat_status'
  ) {
    return true;
  }
  if (norm === 'fx_rate') {
    return (currency || 'VND').trim().toUpperCase() !== 'VND';
  }
  return false;
}

function isFieldUnconfirmedInferred(prov: FieldProvenanceMap, field: string): boolean {
  const entry = prov[field];
  return Boolean(entry && entry.certainty === 'inferred' && entry.confirmed_by_user !== true);
}

/**
 * Kiểm tra danh sách trường chặn tính toán giá vốn còn thiếu hoặc là 'AI ước lượng' chưa xác nhận.
 * Chỉ dùng để cảnh báo trên nút Lưu / Lưu tạm (không cảnh báo cho các trường không chặn bộ tính).
 */
export function getBlockingCostFieldWarnings(
  form: CostBlockingCheckForm,
  provenance: FieldProvenanceMap,
  options?: { abnormalFxUnconfirmed?: boolean }
): BlockingCostFieldWarning[] {
  const warnings: BlockingCostFieldWarning[] = [];
  const cur = (form.currency || 'VND').trim().toUpperCase();

  const unitPrice = parseNum(form.unit_price);
  if (isFieldUnconfirmedInferred(provenance, 'unit_price')) {
    warnings.push({ field: 'unit_price', label: 'Đơn giá', reason: 'unconfirmed_inferred' });
  } else if (unitPrice === null || unitPrice <= 0) {
    warnings.push({ field: 'unit_price', label: 'Đơn giá', reason: 'missing' });
  }

  const moq = parseNum(form.moq);
  if (isFieldUnconfirmedInferred(provenance, 'moq')) {
    warnings.push({ field: 'moq', label: 'MOQ / số lượng', reason: 'unconfirmed_inferred' });
  } else if (moq === null || moq < 1) {
    warnings.push({ field: 'moq', label: 'MOQ / số lượng', reason: 'missing' });
  }

  if (!cur) {
    warnings.push({ field: 'currency', label: 'Tiền tệ', reason: 'missing' });
  } else if (cur !== 'VND') {
    const fx = parseNum(form.fx_rate);
    const isAbnormalUnconfirmed =
      options?.abnormalFxUnconfirmed ?? checkAbnormalFxRate(cur, fx).isAbnormal;
    if (isFieldUnconfirmedInferred(provenance, 'fx_rate')) {
      warnings.push({ field: 'fx_rate', label: `Tỷ giá ${cur}`, reason: 'unconfirmed_inferred' });
    } else if (fx === null || fx <= 0) {
      warnings.push({ field: 'fx_rate', label: `Tỷ giá ${cur}`, reason: 'missing' });
    } else if (isAbnormalUnconfirmed) {
      warnings.push({ field: 'fx_rate', label: `Tỷ giá ${cur}`, reason: 'abnormal_unconfirmed' });
    }
  }

  const shipFee = parseNum(form.shipping_fee);
  if (isFieldUnconfirmedInferred(provenance, 'shipping_fee')) {
    warnings.push({ field: 'shipping_fee', label: 'Phí giao hàng', reason: 'unconfirmed_inferred' });
  } else if (
    form.shipping_status === 'unconfirmed' ||
    (form.shipping_status === 'confirmed' && shipFee === null)
  ) {
    warnings.push({ field: 'shipping_fee', label: 'Phí giao hàng', reason: 'missing' });
  }

  const vatPct = parseNum(form.vat_percent);
  if (isFieldUnconfirmedInferred(provenance, 'vat_percent')) {
    warnings.push({ field: 'vat_percent', label: 'Thuế VAT', reason: 'unconfirmed_inferred' });
  } else if (
    form.vat_status === 'unconfirmed' ||
    (form.vat_status === 'confirmed' && vatPct === null)
  ) {
    warnings.push({ field: 'vat_percent', label: 'Thuế VAT', reason: 'missing' });
  }

  return warnings;
}

/**
 * Tách hàng đợi đối chiếu Bước 2 thành:
 * - actionItems: các trường 'AI ước lượng' (inferred) và 'Chưa có' (missing), sắp xếp ưu tiên trường chặn bộ tính lên đầu.
 * - directItems: các trường 'Có ghi rõ' (direct) đã tự chấp nhận để gom vào 1 dòng thu gọn.
 */
export function partitionProvenanceQueue(
  provenance: FieldProvenanceMap,
  form: CostBlockingCheckForm,
  options?: { keepSyntheticFxRate?: boolean; abnormalFxConfirmed?: boolean }
): {
  actionItems: ProvenanceQueueItem[];
  directItems: ProvenanceQueueItem[];
} {
  const cur = (form.currency || 'VND').trim().toUpperCase();
  const actionItems: ProvenanceQueueItem[] = [];
  const directItems: ProvenanceQueueItem[] = [];

  for (const [field, entry] of Object.entries(provenance)) {
    const isBlocking = isCostEngineBlockingField(field, cur);

    if (entry.certainty === 'direct') {
      directItems.push({ field, entry, isBlockingCost: isBlocking });
      continue;
    }

    // Nếu shipping/VAT đã được xác nhận là 'included' (đã gồm trong giá) và AI chỉ ghi 'missing' vì số tiền = null,
    // chuyển sang nhóm đã rõ để không hỏi thừa người dùng.
    if (
      entry.certainty === 'missing' &&
      ((field === 'shipping_fee' && form.shipping_status === 'included') ||
        (field === 'vat_percent' && form.vat_status === 'included'))
    ) {
      directItems.push({
        field,
        entry: { ...entry, certainty: 'direct', confirmed_by_user: true },
        isBlockingCost: false,
      });
      continue;
    }

    actionItems.push({ field, entry, isBlockingCost: isBlocking });
  }

  // Khi báo giá dùng ngoại tệ mà chưa có tỷ giá (hoặc tỷ giá bất thường chưa xác nhận / đang sửa tại chỗ),
  // giữ mục tỷ giá trong danh sách cần xử lý để người dùng hoàn tất mà không bị ẩn ô nhập giữa chừng.
  if (cur !== 'VND' && !provenance.fx_rate) {
    const fx = parseNum(form.fx_rate);
    const isAbnormalUnconfirmed =
      !options?.abnormalFxConfirmed && checkAbnormalFxRate(cur, fx).isAbnormal;
    if (fx === null || fx <= 0 || isAbnormalUnconfirmed || options?.keepSyntheticFxRate) {
      actionItems.push({
        field: 'fx_rate',
        entry: { source_ref: null, certainty: 'missing', confirmed_by_user: false },
        isBlockingCost: true,
        synthetic: true,
      });
    }
  }

  const priorityRank = (item: ProvenanceQueueItem): number => {
    const isConfirmedInferred =
      item.entry.certainty === 'inferred' && item.entry.confirmed_by_user === true;
    if (isConfirmedInferred) return 4;
    if (item.entry.certainty === 'inferred' && item.isBlockingCost) return 0;
    if (item.entry.certainty === 'missing' && item.isBlockingCost) return 1;
    if (item.entry.certainty === 'inferred') return 2;
    return 3;
  };

  actionItems.sort((a, b) => priorityRank(a) - priorityRank(b));

  return { actionItems, directItems };
}
