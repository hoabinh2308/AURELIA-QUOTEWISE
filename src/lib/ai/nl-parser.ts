import type { BasicQuickCalculatorInput } from '@/lib/economics-engine';

export interface RawNlQuickParams {
  unit_import_price: number | null;
  quantity: number | null;
  shipping_fee: number | null;
  selling_price: number | null;
  platform_fee_percent: number | null;
  platform_fee_amount: number | null;
  other_selling_costs: number | null;
  target_profit_per_unit: number | null;
  available_capital: number | null;
  deposit_percent: number | null;
  volumetric_check_requested: boolean;
  follow_up_questions: string[];
}

export interface ValidatedNlQuickResult {
  params: BasicQuickCalculatorInput;
  depositPercent: number | null;
  volumetricCheckRequested: boolean;
  missingQuestions: string[];
  readyForFullMarginCheck: boolean;
}

const cleanNonNeg = (v: number | null | undefined): number | null => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  return v;
};

/**
 * Kiểm tra đầu ra khi AI trích tham số từ câu chữ tự nhiên (Mục 6.2 [AI 4] & Ca 18):
 * AI chỉ điền các tham số có thật trong câu người dùng nói; thiếu giá bán, phí sàn... thì giữ null và hỏi lại, TUYỆT ĐỐI không điền 0 hay đoán thay.
 */
export function validateNaturalLanguageQuickParams(raw: RawNlQuickParams): ValidatedNlQuickResult {
  const unitImportPrice = cleanNonNeg(raw.unit_import_price);
  const quantity =
    typeof raw.quantity === 'number' && Number.isFinite(raw.quantity) && raw.quantity >= 1
      ? Math.floor(raw.quantity)
      : null;
  const shippingFee = cleanNonNeg(raw.shipping_fee);
  const sellingPrice = cleanNonNeg(raw.selling_price);
  const platformFeePercentRaw = cleanNonNeg(raw.platform_fee_percent);
  const platformFeePercent =
    platformFeePercentRaw !== null ? Math.min(100, platformFeePercentRaw) : null;
  const platformFeeAmount = cleanNonNeg(raw.platform_fee_amount);
  const otherSellingCostsPerUnit = cleanNonNeg(raw.other_selling_costs);
  const targetProfitPerUnit =
    typeof raw.target_profit_per_unit === 'number' && Number.isFinite(raw.target_profit_per_unit)
      ? raw.target_profit_per_unit
      : null;
  const availableCapital = cleanNonNeg(raw.available_capital);
  const depositPctRaw = cleanNonNeg(raw.deposit_percent);
  const depositPercent = depositPctRaw !== null ? Math.min(100, depositPctRaw) : null;

  const missingQuestions: string[] = [];
  for (const q of raw.follow_up_questions ?? []) {
    if (typeof q === 'string' && q.trim() !== '' && !missingQuestions.includes(q.trim())) {
      missingQuestions.push(q.trim());
    }
  }

  const pushUnique = (q: string) => {
    if (!missingQuestions.some((item) => item.toLowerCase() === q.toLowerCase())) {
      missingQuestions.push(q);
    }
  };

  if (unitImportPrice === null) {
    pushUnique('Đơn giá nhập mỗi sản phẩm là bao nhiêu?');
  }
  if (quantity === null) {
    pushUnique('Bạn dự kiến nhập bao nhiêu sản phẩm?');
  }
  if (sellingPrice === null) {
    pushUnique('Giá bán lẻ dự kiến mỗi sản phẩm là bao nhiêu?');
  }
  if (platformFeePercent === null && platformFeeAmount === null) {
    pushUnique('Phí sàn / phí bán hàng dự kiến là bao nhiêu (%) hoặc bao nhiêu tiền mỗi đơn?');
  }

  return {
    params: {
      unitImportPrice,
      quantity,
      shippingFee,
      sellingPrice,
      platformFeePercent,
      platformFeeAmount,
      otherSellingCostsPerUnit,
      targetProfitPerUnit,
      availableCapital,
    },
    depositPercent,
    volumetricCheckRequested: raw.volumetric_check_requested === true,
    missingQuestions,
    readyForFullMarginCheck:
      unitImportPrice !== null &&
      quantity !== null &&
      sellingPrice !== null &&
      (platformFeePercent !== null || platformFeeAmount !== null),
  };
}
