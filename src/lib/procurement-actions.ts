import {
  getDefaultWeightsForMode,
  type CommercialRiskFlag,
  type DepositVariantInput,
  type DimensionUnit,
  type PriceTier,
  type ProcurementMode,
  type SellingFeeLineInput,
  type WeightUnit,
} from '@/lib/economics-engine';
import {
  sanitizePayeeNameWithoutBankAccount,
  sanitizePIIBeforeAI,
} from '@/lib/privacy-sanitizer';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import { normalizeUnitLabel } from '@/lib/unit-normalizer';
import type {
  AiAmbiguity,
  Batch,
  DocType,
  FieldProvenanceMap,
  Quote,
} from '@/types/database';
import { mutateWithSchemaFallback, type DbErrorLike } from '@/components/layout/db-error';

export interface SupabaseLike {
  storage: {
    from(bucket: string): {
      remove(paths: string[]): PromiseLike<{ data: unknown; error: DbErrorLike | null }>;
    };
  };
  from(table: string): {
    update(payload: Record<string, unknown>): {
      eq(col: string, val: string): PromiseLike<{ data: unknown; error: DbErrorLike | null }>;
    };
    delete(): {
      eq(col: string, val: string): PromiseLike<{ data: unknown; error: DbErrorLike | null }>;
    };
  };
}

export interface SupabaseRecordMutateLike {
  from(table: string): {
    insert(payload: Record<string, unknown>): {
      select(columns: string): {
        single(): PromiseLike<{ data: unknown; error: DbErrorLike | null }>;
      };
    };
    update(payload: Record<string, unknown>): {
      eq(col: string, val: string): {
        select(columns: string): {
          single(): PromiseLike<{ data: unknown; error: DbErrorLike | null }>;
        };
      };
    };
  };
}

export interface CreateBatchInput {
  title: string;
  product_name: string;
  unit_label?: string;
  procurement_mode: ProcurementMode;
  target_quantity: number;
  usable_inventory?: number;
  expected_selling_price?: number | null;
  platform_fee_percent?: number | null;
  target_profit_per_unit?: number | null;
  contingency_percent?: number | null;
  selling_fee_lines?: SellingFeeLineInput[];
  max_deposit_budget?: number | null;
  required_delivery_date?: string | null;
  origin_country_code?: string;
  default_currency?: string;
  default_weight_unit?: WeightUnit;
  default_length_unit?: DimensionUnit;
}

export interface SaveQuoteInput {
  batch_id: string | null;
  doc_type?: DocType;
  supplier_name: string;
  supplier_contact?: string | null;
  seller_type?: 'self_declared' | 'verified' | 'unknown';
  payee_name?: string | null;
  inspection_plan?: string | null;
  source_type?: 'text' | 'file' | 'manual';
  raw_source_text?: string | null;
  source_language?: string | null;
  translated_text?: string | null;
  pii_masked_before_ai?: boolean;
  source_file_path?: string | null;
  source_file_mime?: string | null;
  source_ref?: Record<string, string | null>;
  field_provenance?: FieldProvenanceMap;
  prompt_version?: string | null;
  quoted_item_name?: string | null;
  quoted_unit?: string | null;
  conversion_factor?: number | null;
  currency?: string;
  fx_rate?: number | null;
  fx_rate_date?: string | null;
  fx_rate_source?: string | null;
  price_basis?: 'ex_factory' | 'foreign_warehouse' | 'delivered_shop' | 'unknown';
  unit_price: number | null;
  moq: number | null;
  price_tiers?: PriceTier[];
  shipping_status: 'confirmed' | 'unconfirmed' | 'included';
  shipping_fee: number | null;
  vat_status: 'confirmed' | 'unconfirmed' | 'included';
  vat_percent: number | null;
  deposit_percent: number | null;
  deposit_base: 'goods_only' | 'total_order' | 'unconfirmed';
  deposit_variants?: DepositVariantInput[];
  delivery_status: 'confirmed' | 'unconfirmed';
  estimated_delivery_date?: string | null;
  lead_time_days?: number | null;
  quote_valid_until?: string | null;
  ai_ambiguities?: AiAmbiguity[];
  commercial_risk_flags?: CommercialRiskFlag[];
  user_notes?: string | null;
  is_reviewed_by_user: boolean;
}

export interface UpdateBatchInput {
  title: string;
  product_name: string;
  unit_label: string;
  procurement_mode: ProcurementMode;
  target_quantity: number;
  status: Batch['status'];
}

const clampPct = (v: number | null | undefined): number | null => {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return Math.min(100, Math.max(0, v));
};

const nonNeg = (v: number | null | undefined): number | null => {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return Math.max(0, v);
};

/**
 * Luật F: Luôn che SĐT, Email, STK trước khi lưu văn bản nguồn vào cơ sở dữ liệu.
 */
export function sanitizeTextForStorage(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  return sanitizePIIBeforeAI(trimmed).sanitizedText;
}

/**
 * Đọc mức ngân sách chuyển trước tham chiếu do chủ shop tự lưu trong Cài đặt.
 * Trả về null nếu chưa lưu hoặc <= 0; không bao giờ tự điền sẵn 0.
 */
export function parseSavedDefaultDepositBudget(
  userMetadata: Record<string, unknown> | null | undefined
): number | null {
  if (!userMetadata) return null;
  const raw = userMetadata.default_deposit_budget;
  const parsed =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string'
      ? (parseLocaleNumber(raw) ?? Number.NaN)
      : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

/**
 * Hàm tạo đợt nhập hàng dùng chung cho biểu mẫu tạo đợt và khởi tạo nhanh,
 * đảm bảo đi qua cùng một bước chuẩn hóa dữ liệu và ràng buộc kiểm tra của bảng procurement_batches.
 */
export async function createBatchRecord(
  supabase: SupabaseRecordMutateLike,
  userId: string,
  input: CreateBatchInput
): Promise<{ data: { id: string } | null; error: DbErrorLike | null }> {
  const title = input.title.trim();
  const productName = input.product_name.trim();
  if (!title || !productName) {
    return {
      data: null,
      error: { message: 'Vui lòng nhập đầy đủ tên đợt nhập và mặt hàng.' },
    };
  }

  const mode: ProcurementMode =
    input.procurement_mode === 'regular_restock' || input.procurement_mode === 'campaign_urgent'
      ? input.procurement_mode
      : 'starter_test';
  const w = getDefaultWeightsForMode(mode);
  const originCountry = (input.origin_country_code ?? 'VN').trim() || 'VN';
  const cleanQty = Number.isFinite(input.target_quantity)
    ? Math.max(0, Math.floor(input.target_quantity))
    : 0;
  const cleanInventory =
    input.usable_inventory !== undefined && Number.isFinite(input.usable_inventory)
      ? Math.max(0, Math.floor(input.usable_inventory))
      : 0;
  const parsedBudget = nonNeg(input.max_deposit_budget);

  const payload: Record<string, unknown> = {
    user_id: userId,
    title,
    product_name: productName,
    unit_label: (input.unit_label ?? 'cái').trim() || 'cái',
    procurement_mode: mode,
    target_quantity: cleanQty,
    usable_inventory: cleanInventory,
    max_deposit_budget: parsedBudget,
    sourcing_scope: originCountry === 'VN' ? 'domestic' : 'foreign',
    origin_country_code: originCountry,
    default_currency: (input.default_currency ?? 'VND').trim() || 'VND',
    default_weight_unit: input.default_weight_unit ?? 'kg',
    default_length_unit: input.default_length_unit ?? 'cm',
    weight_cost: w.cost,
    weight_deposit: w.deposit,
    weight_speed: w.speed,
  };

  if (input.expected_selling_price !== undefined) {
    payload.expected_selling_price = nonNeg(input.expected_selling_price);
  }
  if (input.platform_fee_percent !== undefined) {
    payload.platform_fee_percent = clampPct(input.platform_fee_percent) ?? 0;
  }
  if (input.target_profit_per_unit !== undefined) {
    payload.target_profit_per_unit =
      input.target_profit_per_unit !== null && Number.isFinite(input.target_profit_per_unit)
        ? input.target_profit_per_unit
        : null;
  }
  if (input.contingency_percent !== undefined) {
    payload.contingency_percent = clampPct(input.contingency_percent);
  }
  if (input.selling_fee_lines !== undefined) {
    payload.selling_fee_lines = input.selling_fee_lines;
  }
  if (input.required_delivery_date !== undefined) {
    payload.required_delivery_date = input.required_delivery_date || null;
  }

  const res = await mutateWithSchemaFallback(
    payload,
    (safePayload) =>
      supabase.from('procurement_batches').insert(safePayload).select('id').single(),
    20,
    'procurement_batches'
  );

  const createdId = (res.data as { id?: string } | null)?.id ?? null;
  return {
    data: createdId ? { id: createdId } : null,
    error: res.error,
  };
}

/**
 * Hàm lưu (thêm mới hoặc cập nhật) báo giá dùng chung cho ngăn kéo báo giá và khởi tạo nhanh,
 * đảm bảo chuẩn hóa số liệu, che thông tin nhạy cảm và tuân thủ đúng check constraint của supplier_quotes.
 */
export async function saveQuoteRecord(
  supabase: SupabaseRecordMutateLike,
  userId: string,
  input: SaveQuoteInput,
  existingQuoteId?: string | null
): Promise<{ data: { id: string } | null; error: DbErrorLike | null }> {
  const supplierName = input.supplier_name.trim();
  if (!supplierName) {
    return {
      data: null,
      error: { message: 'Hãy nhập tên nhà cung cấp ở mục "Nhà cung cấp *" trước khi lưu.' },
    };
  }

  const reviewed = Boolean(input.is_reviewed_by_user);

  const rawConversion = input.conversion_factor ?? null;
  if (
    rawConversion !== null &&
    (!Number.isFinite(rawConversion) || rawConversion < 0 || (reviewed && rawConversion === 0))
  ) {
    return {
      data: null,
      error: {
        message: 'Hệ số quy đổi về ĐVT đợt phải lớn hơn 0 (hoặc để trống nếu cùng đơn vị).',
      },
    };
  }
  const conversionFactor = rawConversion !== null && rawConversion > 0 ? rawConversion : null;

  const currency = (input.currency ?? 'VND').trim().toUpperCase() || 'VND';
  const rawFxRate = currency !== 'VND' ? (input.fx_rate ?? null) : null;
  if (
    rawFxRate !== null &&
    (!Number.isFinite(rawFxRate) || rawFxRate < 0 || (reviewed && rawFxRate === 0))
  ) {
    return {
      data: null,
      error: { message: `Tỷ giá quy đổi ${currency} → VND phải lớn hơn 0.` },
    };
  }
  const safeFxRate = rawFxRate !== null && rawFxRate > 0 ? rawFxRate : null;

  const payeeCheck = sanitizePayeeNameWithoutBankAccount(input.payee_name ?? '');
  if (payeeCheck.rejectedBankAccount) {
    return {
      data: null,
      error: {
        message: payeeCheck.error ?? 'Không nhập số tài khoản vào tên bên nhận tiền.',
      },
    };
  }

  const shippingStatus: 'confirmed' | 'unconfirmed' | 'included' =
    input.shipping_status === 'confirmed' || input.shipping_status === 'included'
      ? input.shipping_status
      : 'unconfirmed';
  const vatStatus: 'confirmed' | 'unconfirmed' | 'included' =
    input.vat_status === 'confirmed' || input.vat_status === 'included'
      ? input.vat_status
      : 'unconfirmed';
  const depositBase: 'goods_only' | 'total_order' | 'unconfirmed' =
    input.deposit_base === 'goods_only' || input.deposit_base === 'total_order'
      ? input.deposit_base
      : 'unconfirmed';
  const deliveryStatus: 'confirmed' | 'unconfirmed' =
    input.delivery_status === 'confirmed' ? 'confirmed' : 'unconfirmed';
  const sellerType: 'self_declared' | 'verified' | 'unknown' =
    input.seller_type === 'self_declared' || input.seller_type === 'verified'
      ? input.seller_type
      : 'unknown';
  const priceBasis: 'ex_factory' | 'foreign_warehouse' | 'delivered_shop' | 'unknown' =
    input.price_basis === 'ex_factory' ||
    input.price_basis === 'foreign_warehouse' ||
    input.price_basis === 'delivered_shop'
      ? input.price_basis
      : 'unknown';

  const sanitizedRawText = input.raw_source_text
    ? sanitizeTextForStorage(input.raw_source_text)
    : null;
  const sanitizedContact = input.supplier_contact
    ? sanitizeTextForStorage(input.supplier_contact)
    : null;
  const sanitizedInspection = input.inspection_plan
    ? sanitizeTextForStorage(input.inspection_plan)
    : null;
  const sanitizedTranslated = input.translated_text
    ? sanitizeTextForStorage(input.translated_text)
    : null;
  const sanitizedNotes = input.user_notes ? sanitizeTextForStorage(input.user_notes) : null;

  const moq = input.moq !== null && Number.isFinite(input.moq) && input.moq >= 1
    ? Math.floor(input.moq)
    : null;
  const lead =
    input.lead_time_days !== null &&
    input.lead_time_days !== undefined &&
    Number.isFinite(input.lead_time_days)
      ? Math.max(0, Math.round(input.lead_time_days))
      : null;

  const sourceFilePath = input.source_file_path ?? null;
  const sourceType: 'text' | 'file' | 'manual' =
    input.source_type ?? (sourceFilePath ? 'file' : sanitizedRawText ? 'text' : 'manual');

  const safeTiers = (input.price_tiers ?? [])
    .filter(
      (t) =>
        Number.isFinite(t.min_qty) &&
        t.min_qty >= 1 &&
        Number.isFinite(t.unit_price) &&
        t.unit_price >= 0
    )
    .map((t) => ({ min_qty: Math.floor(t.min_qty), unit_price: t.unit_price }));

  const safeVariants: DepositVariantInput[] = (input.deposit_variants ?? []).map((v, idx) => ({
    id: v.id || `var-${idx + 1}`,
    label: v.label?.trim() || undefined,
    depositPercent: clampPct(v.depositPercent),
    depositBase:
      v.depositBase === 'goods_only' || v.depositBase === 'total_order'
        ? v.depositBase
        : 'unconfirmed',
    buyingAgentFeePercent: clampPct(v.buyingAgentFeePercent),
    collectAgentFeeUpfront: v.collectAgentFeeUpfront !== false,
  }));

  const payload: Record<string, unknown> = {
    batch_id: input.batch_id || null,
    doc_type: input.doc_type ?? 'supplier_quote',
    supplier_name: supplierName,
    supplier_contact: sanitizedContact,
    seller_type: sellerType,
    payee_name: payeeCheck.payeeName,
    inspection_plan: sanitizedInspection,
    source_type: sourceType,
    raw_source_text: sanitizedRawText,
    source_language: input.source_language ?? null,
    translated_text: sanitizedTranslated,
    pii_masked_before_ai: input.pii_masked_before_ai ?? true,
    source_file_path: sourceFilePath,
    source_file_mime: input.source_file_mime ?? null,
    source_ref: input.source_ref ?? {},
    field_provenance: input.field_provenance ?? {},
    prompt_version: input.prompt_version ?? null,
    quoted_item_name: input.quoted_item_name || null,
    quoted_unit: normalizeUnitLabel(input.quoted_unit),
    conversion_factor: conversionFactor,
    currency,
    fx_rate: safeFxRate,
    fx_rate_date: currency !== 'VND' ? input.fx_rate_date || null : null,
    fx_rate_source: currency !== 'VND' ? (input.fx_rate_source ?? '').trim() || null : null,
    price_basis: priceBasis,
    unit_price: nonNeg(input.unit_price),
    moq,
    price_tiers: safeTiers,
    shipping_status: shippingStatus,
    shipping_fee: shippingStatus === 'confirmed' ? nonNeg(input.shipping_fee) : null,
    vat_status: vatStatus,
    vat_percent: vatStatus === 'confirmed' ? clampPct(input.vat_percent) : null,
    deposit_percent: clampPct(input.deposit_percent),
    deposit_base: depositBase,
    deposit_variants: safeVariants,
    delivery_status: deliveryStatus,
    estimated_delivery_date: input.estimated_delivery_date || null,
    lead_time_days: lead,
    quote_valid_until: input.quote_valid_until || null,
    ai_ambiguities: input.ai_ambiguities ?? [],
    commercial_risk_flags: input.commercial_risk_flags ?? [],
    user_notes: sanitizedNotes,
    is_reviewed_by_user: reviewed,
  };

  const res = await mutateWithSchemaFallback(
    existingQuoteId ? payload : { ...payload, user_id: userId },
    (safePayload) =>
      existingQuoteId
        ? supabase.from('supplier_quotes').update(safePayload).eq('id', existingQuoteId).select('id').single()
        : supabase.from('supplier_quotes').insert(safePayload).select('id').single(),
    25,
    'supplier_quotes'
  );

  const savedId = (res.data as { id?: string } | null)?.id ?? existingQuoteId ?? null;
  return {
    data: savedId ? { id: savedId } : null,
    error: res.error,
  };
}

export async function updateBatchMetadata(
  supabase: SupabaseLike,
  batchId: string,
  input: UpdateBatchInput
): Promise<{ error: DbErrorLike | null }> {
  const title = input.title.trim();
  const productName = input.product_name.trim();
  if (!title || !productName) {
    return { error: { message: 'Vui lòng nhập đầy đủ tên đợt nhập và mặt hàng.' } };
  }

  const cleanQty = Number.isFinite(input.target_quantity)
    ? Math.max(0, Math.floor(input.target_quantity))
    : 0;

  const { error } = await mutateWithSchemaFallback(
    {
      title,
      product_name: productName,
      unit_label: input.unit_label.trim() || 'cái',
      procurement_mode: input.procurement_mode,
      target_quantity: cleanQty,
      status: input.status,
    },
    (safePayload) => supabase.from('procurement_batches').update(safePayload).eq('id', batchId)
  );

  return { error };
}

export async function deleteBatchRecord(
  supabase: SupabaseLike,
  batchId: string
): Promise<{ error: DbErrorLike | null }> {
  const { error } = await supabase.from('procurement_batches').delete().eq('id', batchId);
  return { error };
}

export async function unassignQuoteToInbox(
  supabase: SupabaseLike,
  quote: Pick<Quote, 'id'>,
  currentBatch?: Pick<Batch, 'id' | 'selected_quote_id' | 'status'> | null
): Promise<{ error: DbErrorLike | null }> {
  const { error } = await supabase
    .from('supplier_quotes')
    .update({ batch_id: null })
    .eq('id', quote.id);

  if (error) return { error };

  if (currentBatch && currentBatch.selected_quote_id === quote.id) {
    const nextStatus: Batch['status'] =
      currentBatch.status === 'selected' ? 'open' : currentBatch.status;
    const batchRes = await supabase
      .from('procurement_batches')
      .update({ selected_quote_id: null, status: nextStatus })
      .eq('id', currentBatch.id);
    if (batchRes.error) return { error: batchRes.error };
  }

  return { error: null };
}

export async function deleteQuoteAndSourceFile(
  supabase: SupabaseLike,
  quote: Pick<Quote, 'id' | 'source_file_path'>,
  currentBatch?: Pick<Batch, 'id' | 'selected_quote_id' | 'status'> | null
): Promise<{ error: DbErrorLike | null }> {
  if (quote.source_file_path) {
    const storageRes = await supabase.storage
      .from('quote-sources')
      .remove([quote.source_file_path]);
    if (storageRes.error) {
      return { error: storageRes.error };
    }
  }

  if (currentBatch && currentBatch.selected_quote_id === quote.id) {
    const nextStatus: Batch['status'] =
      currentBatch.status === 'selected' ? 'open' : currentBatch.status;
    const batchRes = await supabase
      .from('procurement_batches')
      .update({ selected_quote_id: null, status: nextStatus })
      .eq('id', currentBatch.id);
    if (batchRes.error) return { error: batchRes.error };
  }

  const { error } = await supabase.from('supplier_quotes').delete().eq('id', quote.id);
  return { error };
}

/**
 * Kiểm quyền sở hữu đường dẫn tệp theo shop (userId) trước mọi thao tác lưu trữ / xóa (Phụ lục C mục 1B.1).
 */
export function assertStoragePathOwnedByShop(
  userId: string,
  filePath: string | null | undefined
): boolean {
  const cleanUser = userId.trim();
  const cleanPath = (filePath ?? '').trim();
  if (!cleanUser || !cleanPath) return false;
  if (cleanPath.includes('..') || cleanPath.startsWith('/')) return false;
  return cleanPath.startsWith(`${cleanUser}/`);
}

/**
 * Xóa tệp trên bucket 'quote-sources' theo yêu cầu của shop sau khi xác minh quyền sở hữu.
 */
export async function deleteOwnedStorageFile(
  supabase: SupabaseLike,
  userId: string,
  filePath: string,
  quoteId?: string
): Promise<{ error: DbErrorLike | null }> {
  if (!assertStoragePathOwnedByShop(userId, filePath)) {
    return {
      error: {
        message: 'Bạn không có quyền truy cập hoặc xóa tệp lưu trữ không thuộc shop của mình.',
      },
    };
  }

  const storageRes = await supabase.storage.from('quote-sources').remove([filePath]);
  if (storageRes.error) {
    return { error: storageRes.error };
  }

  if (quoteId) {
    const dbRes = await supabase
      .from('supplier_quotes')
      .update({ source_file_path: null, source_file_mime: null })
      .eq('id', quoteId);
    if (dbRes.error) {
      return { error: dbRes.error };
    }
  }

  return { error: null };
}
