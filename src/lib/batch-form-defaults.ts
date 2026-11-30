import type {
  DimensionUnit,
  SellingFeeLineInput,
  WeightUnit,
} from '@/lib/economics-engine';
import type { Batch } from '@/types/database';

export interface LatestBatchReusableDefaults {
  originCountry: string;
  defaultCurrency: string;
  defaultWeightUnit: WeightUnit;
  defaultLengthUnit: DimensionUnit;
  platformFeePercent: string;
  contingencyPercent: string;
  sellingFeeLines: SellingFeeLineInput[];
}

export type LatestBatchSource = Partial<
  Pick<
    Batch,
    | 'origin_country_code'
    | 'default_currency'
    | 'default_weight_unit'
    | 'default_length_unit'
    | 'platform_fee_percent'
    | 'contingency_percent'
    | 'selling_fee_lines'
  >
>;

function normalizeWeightUnit(value: unknown): WeightUnit {
  return value === 'lb' || value === 'g' || value === 'kg' ? value : 'kg';
}

function normalizeDimensionUnit(value: unknown): DimensionUnit {
  return value === 'inch' || value === 'm' || value === 'cm' ? value : 'cm';
}

function cloneSellingFeeLines(lines: unknown): SellingFeeLineInput[] {
  if (!Array.isArray(lines)) return [];
  return lines
    .filter((item): item is SellingFeeLineInput => Boolean(item && typeof item === 'object'))
    .map((line, idx) => ({
      id: typeof line.id === 'string' && line.id.trim() ? line.id : `sf-prefill-${idx + 1}`,
      label: typeof line.label === 'string' ? line.label : '',
      basis:
        line.basis === 'listed_price' ||
        line.basis === 'customer_paid' ||
        line.basis === 'settlement_amount' ||
        line.basis === 'fixed_per_order'
          ? line.basis
          : 'listed_price',
      ratePercent:
        typeof line.ratePercent === 'number' && Number.isFinite(line.ratePercent)
          ? line.ratePercent
          : null,
      fixedAmount:
        typeof line.fixedAmount === 'number' && Number.isFinite(line.fixedAmount)
          ? line.fixedAmount
          : null,
      payer:
        line.payer === 'customer' || line.payer === 'platform' || line.payer === 'shop'
          ? line.payer
          : 'shop',
      status: line.status === 'unconfirmed' ? 'unconfirmed' : 'confirmed',
    }));
}

/**
 * Rút ra các thiết lập dùng lại từ đợt nhập gần nhất khi tạo đợt mới (P11):
 * - Tự điền: nguồn hàng, tiền tệ, hệ đo (kg/lb, cm/inch), phí sàn %, dự phòng phát sinh %, chi phí bán khác.
 * - KHÔNG điền: tên đợt, tên mặt hàng, số lượng, giá bán.
 */
export function extractDefaultsFromLatestBatch(
  latestBatch: LatestBatchSource | null | undefined
): LatestBatchReusableDefaults | null {
  if (!latestBatch) return null;

  const originCountry =
    typeof latestBatch.origin_country_code === 'string' && latestBatch.origin_country_code.trim()
      ? latestBatch.origin_country_code.trim()
      : 'VN';
  const defaultCurrency =
    typeof latestBatch.default_currency === 'string' && latestBatch.default_currency.trim()
      ? latestBatch.default_currency.trim().toUpperCase()
      : 'VND';

  const platformFeePercent =
    typeof latestBatch.platform_fee_percent === 'number' &&
    Number.isFinite(latestBatch.platform_fee_percent)
      ? String(latestBatch.platform_fee_percent)
      : '';

  const contingencyPercent =
    typeof latestBatch.contingency_percent === 'number' &&
    Number.isFinite(latestBatch.contingency_percent)
      ? String(latestBatch.contingency_percent)
      : '';

  return {
    originCountry,
    defaultCurrency,
    defaultWeightUnit: normalizeWeightUnit(latestBatch.default_weight_unit),
    defaultLengthUnit: normalizeDimensionUnit(latestBatch.default_length_unit),
    platformFeePercent,
    contingencyPercent,
    sellingFeeLines: cloneSellingFeeLines(latestBatch.selling_fee_lines),
  };
}

export function sanitizeSellingFeeLinesForBatch(
  lines: SellingFeeLineInput[]
): SellingFeeLineInput[] {
  return lines
    .filter((line) => line.label.trim() !== '')
    .map((line, idx) => ({
      ...line,
      id: line.id || `sf-${idx + 1}`,
      label: line.label.trim(),
      ratePercent:
        line.basis === 'fixed_per_order'
          ? null
          : typeof line.ratePercent === 'number' && Number.isFinite(line.ratePercent)
            ? Math.min(100, Math.max(0, line.ratePercent))
            : null,
      fixedAmount:
        line.basis === 'fixed_per_order' &&
        typeof line.fixedAmount === 'number' &&
        Number.isFinite(line.fixedAmount)
          ? Math.max(0, line.fixedAmount)
          : null,
    }));
}
