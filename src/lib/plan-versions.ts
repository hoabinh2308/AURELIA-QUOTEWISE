import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type { PlanVersion } from '@/types/database';

export interface SnapshotBatchInput {
  id: string;
  title?: string;
  product_name?: string;
  unit_label?: string;
  target_quantity?: number;
  usable_inventory?: number;
  expected_selling_price?: number | null;
  platform_fee_percent?: number | null;
  max_deposit_budget?: number | null;
  contingency_percent?: number | null;
  default_currency?: string;
  selection_note?: string | null;
}

export interface SnapshotQuoteInput {
  id: string;
  supplier_name: string;
  unit_price: number | null;
  currency?: string;
  fx_rate?: number | null;
  moq?: number | null;
  shipping_fee?: number | null;
  vat_percent?: number | null;
  deposit_percent?: number | null;
  deposit_base?: string;
  price_basis?: string;
  estimated_delivery_date?: string | null;
  raw_source_text?: string | null;
}

export interface SnapshotEvaluationInput {
  quoteId: string;
  cashRequiredToday: number | null;
  totalKnownCost: number | null;
  landedCostPerUnit: number | null;
  remainingPayableLater: number | null;
}

export function buildPlanVersionSnapshot(params: {
  userId: string;
  batch: SnapshotBatchInput;
  quote: SnapshotQuoteInput;
  evaluation: SnapshotEvaluationInput | null;
  existingVersions: ReadonlyArray<{ version_number: number }>;
  selectionNote?: string | null;
}): Omit<PlanVersion, 'id' | 'created_at'> {
  const maxVersion = (params.existingVersions ?? []).reduce(
    (max, item) => (item.version_number > max ? item.version_number : max),
    0
  );

  const deepClone = <T>(val: T): T => JSON.parse(JSON.stringify(val)) as T;
  const cleanRaw = params.quote.raw_source_text
    ? sanitizeTextForStorage(params.quote.raw_source_text)
    : null;
  const cleanNote = params.selectionNote ?? params.batch.selection_note ?? null;

  return {
    user_id: params.userId,
    batch_id: params.batch.id,
    quote_id: params.quote.id,
    version_number: maxVersion + 1,
    selection_note: cleanNote ? sanitizeTextForStorage(cleanNote) : null,
    snapshot_quote: deepClone({
      id: params.quote.id,
      supplier_name: params.quote.supplier_name,
      unit_price: params.quote.unit_price,
      currency: params.quote.currency ?? 'VND',
      fx_rate: params.quote.fx_rate ?? null,
      moq: params.quote.moq ?? null,
      shipping_fee: params.quote.shipping_fee ?? null,
      vat_percent: params.quote.vat_percent ?? null,
      deposit_percent: params.quote.deposit_percent ?? null,
      deposit_base: params.quote.deposit_base ?? 'unconfirmed',
      price_basis: params.quote.price_basis ?? 'unknown',
      estimated_delivery_date: params.quote.estimated_delivery_date ?? null,
    }),
    snapshot_assumptions: deepClone({
      title: params.batch.title ?? null,
      product_name: params.batch.product_name ?? null,
      unit_label: params.batch.unit_label ?? null,
      target_quantity: params.batch.target_quantity ?? null,
      usable_inventory: params.batch.usable_inventory ?? null,
      expected_selling_price: params.batch.expected_selling_price ?? null,
      platform_fee_percent: params.batch.platform_fee_percent ?? null,
      max_deposit_budget: params.batch.max_deposit_budget ?? null,
      contingency_percent: params.batch.contingency_percent ?? null,
      default_currency: params.batch.default_currency ?? 'VND',
    }),
    snapshot_evaluation: params.evaluation
      ? deepClone({
          quoteId: params.evaluation.quoteId,
          cashRequiredToday: params.evaluation.cashRequiredToday,
          totalKnownCost: params.evaluation.totalKnownCost,
          landedCostPerUnit: params.evaluation.landedCostPerUnit,
          remainingPayableLater: params.evaluation.remainingPayableLater,
        })
      : {},
    snapshot_raw_message: cleanRaw,
  };
}

export interface PlanVersionFieldDiff {
  field: string;
  label: string;
  oldValue: unknown;
  newValue: unknown;
}

const COMPARE_QUOTE_KEYS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'supplier_name', label: 'Nhà cung cấp' },
  { key: 'unit_price', label: 'Đơn giá' },
  { key: 'currency', label: 'Tiền tệ' },
  { key: 'fx_rate', label: 'Tỷ giá' },
  { key: 'moq', label: 'MOQ' },
  { key: 'shipping_fee', label: 'Phí vận chuyển' },
  { key: 'vat_percent', label: 'VAT (%)' },
  { key: 'deposit_percent', label: 'Tỷ lệ cọc (%)' },
  { key: 'deposit_base', label: 'Cơ sở cọc' },
  { key: 'price_basis', label: 'Điều kiện giá' },
  { key: 'estimated_delivery_date', label: 'Ngày giao dự kiến' },
];

const COMPARE_EVAL_KEYS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'cashRequiredToday', label: 'Phải chuyển hôm nay' },
  { key: 'totalKnownCost', label: 'Tổng đã biết' },
  { key: 'landedCostPerUnit', label: 'Giá vốn / đơn vị' },
  { key: 'remainingPayableLater', label: 'Còn trả sau' },
];

export function diffPlanVersions(
  older: PlanVersion,
  newer: PlanVersion
): PlanVersionFieldDiff[] {
  const diffs: PlanVersionFieldDiff[] = [];

  for (const { key, label } of COMPARE_QUOTE_KEYS) {
    const oldVal = older.snapshot_quote?.[key] ?? null;
    const newVal = newer.snapshot_quote?.[key] ?? null;
    if (oldVal !== newVal) {
      diffs.push({ field: key, label, oldValue: oldVal, newValue: newVal });
    }
  }

  for (const { key, label } of COMPARE_EVAL_KEYS) {
    const oldVal = older.snapshot_evaluation?.[key] ?? null;
    const newVal = newer.snapshot_evaluation?.[key] ?? null;
    if (oldVal !== newVal) {
      diffs.push({ field: key, label, oldValue: oldVal, newValue: newVal });
    }
  }

  if ((older.selection_note ?? null) !== (newer.selection_note ?? null)) {
    diffs.push({
      field: 'selection_note',
      label: 'Ghi chú quyết định chốt',
      oldValue: older.selection_note ?? null,
      newValue: newer.selection_note ?? null,
    });
  }

  return diffs;
}

export function resolveFrozenView(
  versions: ReadonlyArray<PlanVersion>,
  selectedVersionId: string | null | undefined,
  liveQuote: SnapshotQuoteInput | null | undefined
): {
  activeVersion: PlanVersion | null;
  latestVersion: PlanVersion | null;
  liveQuoteModifiedSinceFreeze: boolean;
} {
  if (!versions || versions.length === 0) {
    return {
      activeVersion: null,
      latestVersion: null,
      liveQuoteModifiedSinceFreeze: false,
    };
  }

  const sortedDesc = [...versions].sort((a, b) => b.version_number - a.version_number);
  const latestVersion = sortedDesc[0];
  const activeVersion =
    (selectedVersionId ? sortedDesc.find((v) => v.id === selectedVersionId) : null) ??
    latestVersion;

  const QUOTE_FIELD_DEFAULTS: Record<string, unknown> = {
    currency: 'VND',
    deposit_base: 'unconfirmed',
    price_basis: 'unknown',
  };

  let liveQuoteModifiedSinceFreeze = false;
  if (liveQuote && latestVersion.quote_id === liveQuote.id) {
    for (const { key } of COMPARE_QUOTE_KEYS) {
      const fallback = QUOTE_FIELD_DEFAULTS[key] ?? null;
      const snapVal = latestVersion.snapshot_quote?.[key] ?? fallback;
      const liveVal = (liveQuote as unknown as Record<string, unknown>)[key] ?? fallback;
      if (snapVal !== liveVal) {
        liveQuoteModifiedSinceFreeze = true;
        break;
      }
    }
  }

  return {
    activeVersion,
    latestVersion,
    liveQuoteModifiedSinceFreeze,
  };
}
