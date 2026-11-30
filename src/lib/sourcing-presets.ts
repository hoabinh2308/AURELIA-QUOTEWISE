import type { DimensionUnit, WeightUnit } from '@/lib/economics-engine';

export interface SourcingPreset {
  code: string;
  label: string;
  scope: 'domestic' | 'foreign';
  currency: string | null;
  weightUnit: WeightUnit | null;
  lengthUnit: DimensionUnit | null;
}

export const SOURCING_COUNTRY_LIST: readonly SourcingPreset[] = [
  {
    code: 'VN',
    label: 'Trong nước (Việt Nam)',
    scope: 'domestic',
    currency: 'VND',
    weightUnit: 'kg',
    lengthUnit: 'cm',
  },
  {
    code: 'CN',
    label: 'Trung Quốc',
    scope: 'foreign',
    currency: 'CNY',
    weightUnit: 'kg',
    lengthUnit: 'cm',
  },
  {
    code: 'US',
    label: 'Mỹ',
    scope: 'foreign',
    currency: 'USD',
    weightUnit: 'lb',
    lengthUnit: 'inch',
  },
  {
    code: 'TH',
    label: 'Thái Lan',
    scope: 'foreign',
    currency: 'THB',
    weightUnit: 'kg',
    lengthUnit: 'cm',
  },
  {
    code: 'KR',
    label: 'Hàn Quốc',
    scope: 'foreign',
    currency: 'KRW',
    weightUnit: 'kg',
    lengthUnit: 'cm',
  },
  {
    code: 'JP',
    label: 'Nhật Bản',
    scope: 'foreign',
    currency: 'JPY',
    weightUnit: 'kg',
    lengthUnit: 'cm',
  },
  {
    code: 'EU',
    label: 'Châu Âu (EU)',
    scope: 'foreign',
    currency: 'EUR',
    weightUnit: 'kg',
    lengthUnit: 'cm',
  },
  {
    code: 'UK',
    label: 'Anh (UK)',
    scope: 'foreign',
    currency: 'GBP',
    weightUnit: 'kg',
    lengthUnit: 'cm',
  },
  {
    code: 'OTHER',
    label: 'Nước khác',
    scope: 'foreign',
    currency: null,
    weightUnit: null,
    lengthUnit: null,
  },
];

export const SUPPORTED_CURRENCIES: readonly { code: string; label: string }[] = [
  { code: 'VND', label: 'VND (Đồng Việt Nam)' },
  { code: 'CNY', label: 'CNY (Nhân dân tệ)' },
  { code: 'USD', label: 'USD (Đô la Mỹ)' },
  { code: 'THB', label: 'THB (Baht Thái)' },
  { code: 'KRW', label: 'KRW (Won Hàn Quốc)' },
  { code: 'JPY', label: 'JPY (Yên Nhật)' },
  { code: 'EUR', label: 'EUR (Euro)' },
  { code: 'GBP', label: 'GBP (Bảng Anh)' },
  { code: 'SGD', label: 'SGD (Đô la Singapore)' },
  { code: 'AUD', label: 'AUD (Đô la Úc)' },
  { code: 'TWD', label: 'TWD (Đài tệ)' },
];

/**
 * Trả về gợi ý phi tiền (tiền tệ & hệ đo) theo mã nước nguồn hàng.
 * Nước chưa có trong danh sách thì trả về null để người dùng tự chọn (tuyệt đối không mặc định CNY/NDT).
 */
export function getSourcingPreset(countryCode: string | null | undefined): SourcingPreset {
  const clean = (countryCode ?? '').trim().toUpperCase();
  const found = SOURCING_COUNTRY_LIST.find((c) => c.code === clean && c.code !== 'OTHER');
  if (found) return found;
  return {
    code: clean || 'OTHER',
    label: 'Nước khác (tự chọn tiền tệ & hệ đo)',
    scope: 'foreign',
    currency: null,
    weightUnit: null,
    lengthUnit: null,
  };
}
