// src/lib/economics-engine.ts

export const CM_PER_INCH = 2.54;
export const KG_PER_LB = 0.45359237;
export const KG_PER_OZ = KG_PER_LB / 16;
export const CM_PER_METER = 100;
export const GRAMS_PER_KG = 1000;

export type DimensionUnit = 'cm' | 'inch' | 'm';
export type WeightUnit = 'kg' | 'g' | 'lb' | 'oz';

export type ConfirmationStatus = 'confirmed' | 'unconfirmed' | 'included';
export type DepositBaseType = 'goods_only' | 'total_order' | 'unconfirmed';
export type ProcurementMode = 'starter_test' | 'regular_restock' | 'campaign_urgent';

export interface PriceTier {
  min_qty: number;
  unit_price: number;
}

export interface DepositVariantInput {
  id: string;
  label?: string;
  depositPercent: number | null;
  depositBase: DepositBaseType;
  buyingAgentFeePercent: number | null;
  collectAgentFeeUpfront?: boolean;
  upfrontOtherCosts?: number | null;
  daysHeld?: number | null;
}

export interface EvaluatedDepositVariant {
  id: string;
  label: string;
  depositPercent: number | null;
  depositBase: DepositBaseType;
  depositAmount: number | null;
  buyingAgentFee: number;
  upfrontOtherCosts: number;
  cashRequiredToday: number | null;
  totalKnownCost: number | null;
  knownCostPerUnit: number | null;
  remainingPayableLater: number | null;
  capDelta: number | null;
  exceedsCap: boolean;
  isProvisional: boolean;
  missingReasons: string[];
}

export interface DepositVariantComparison {
  extraCashToday: number;
  totalCostSaved: number;
  returnOnExtraCashPercent: number | null;
  annualizedReturnPercent: number | null;
}

export type CostLineType =
  | 'goods'
  | 'domestic_shipping'
  | 'international_freight'
  | 'buying_agent_fee'
  | 'inspection'
  | 'packaging'
  | 'tax'
  | 'certification'
  | 'other';

export type CostLineCalcMethod =
  | 'fixed_total'
  | 'per_unit'
  | 'percent_of_goods'
  | 'per_kg'
  | 'per_cbm';

export type CostLineStatus = 'confirmed' | 'estimated' | 'unconfirmed' | 'included_in_total';
export type FieldCertainty = 'direct' | 'inferred' | 'missing';

export interface QuoteCostLineInput {
  id: string;
  costType: CostLineType;
  label: string;
  calcMethod: CostLineCalcMethod;
  amount: number | null;
  ratePercent: number | null;
  currency?: string;
  fxRate?: number | null;
  status: CostLineStatus;
  payer?: 'buyer' | 'seller' | 'shared' | 'unknown';
  collectTiming?: 'upfront' | 'on_shipment' | 'post_delivery' | 'unknown';
  isFromPrice?: boolean;
  certainty?: FieldCertainty;
  confirmedByUser?: boolean;
}

export type FreightTierBasis = 'weight_kg' | 'volume_cbm' | 'goods_value';
export type FreightBoundaryRule =
  | 'min_inclusive_max_exclusive'
  | 'min_exclusive_max_inclusive'
  | 'both_inclusive'
  | 'unspecified';
export type FreightChargeMethod =
  | 'actual_weight'
  | 'volumetric_weight'
  | 'chargeable_max'
  | 'per_cbm'
  | 'weight_no_volumetric'
  | 'unknown';

export interface FreightRateLineInput {
  id: string;
  carrierName: string;
  destination: string;
  tierBasis: FreightTierBasis;
  minValue: number;
  maxValue: number | null;
  boundaryRule: FreightBoundaryRule;
  chargeMethod: FreightChargeMethod;
  volumetricDivisor: number | null;
  unitRate: number | null;
  currency?: string;
  fxRate?: number | null;
  isFromPrice: boolean;
  status: 'draft' | 'confirmed' | 'unconfirmed';
}

export interface FreightEvaluationResult {
  status:
    | 'no_rates'
    | 'matched'
    | 'out_of_tier'
    | 'boundary_confirmation_required'
    | 'from_price_excluded'
    | 'ambiguous_weight_basis'
    | 'missing_shipment_metrics';
  matchedLineId: string | null;
  appliedWeightKg: number | null;
  volumetricWeightKg: number | null;
  freightCost: number | null;
  scenarios: {
    actualWeight: { weightKg: number; freightCost: number };
    volumetricWeight: { weightKg: number; freightCost: number };
  } | null;
  message: string | null;
  question: string | null;
}

export interface AggregatedCostLinesResult {
  confirmedExtraCosts: number;
  estimatedExtraCosts: number;
  upfrontExtraCosts: number;
  missingItems: string[];
  questions: string[];
}

export interface CommercialRiskFlag {
  category: string;
  severity: 'low' | 'medium' | 'high';
  source_quote: string;
  warning: string;
  negotiation_tip: string;
}

export interface FinalizeDocumentInput {
  id: string;
  title: string;
  status: 'not_received' | 'received_pending_reconcile' | 'reconciled' | 'needs_more';
  requiredBeforeDeposit: boolean;
  quoteId?: string | null;
}

export interface FinalizeReadinessResult {
  canFinalize: boolean;
  blockingDocuments: FinalizeDocumentInput[];
  blockReason: string | null;
}

/**
 * Kiểm tra các chứng từ đánh dấu "bắt buộc trước khi cọc" đã đối chiếu xong chưa.
 * Chưa đối chiếu xong -> giữ ở trạng thái Chờ xác nhận và chặn nút Chốt.
 */
export function evaluateFinalizeReadiness(input: {
  documents: ReadonlyArray<FinalizeDocumentInput>;
  quoteId?: string | null;
}): FinalizeReadinessResult {
  const applicable = (input.documents ?? []).filter(
    (doc) =>
      doc.requiredBeforeDeposit === true &&
      (doc.quoteId === undefined ||
        doc.quoteId === null ||
        (input.quoteId ? doc.quoteId === input.quoteId : true))
  );
  const blockingDocuments = applicable.filter((doc) => doc.status !== 'reconciled');
  if (blockingDocuments.length === 0) {
    return {
      canFinalize: true,
      blockingDocuments: [],
      blockReason: null,
    };
  }
  const titles = blockingDocuments.map((d) => `"${d.title}"`).join(', ');
  return {
    canFinalize: false,
    blockingDocuments,
    blockReason: `Chưa đối chiếu xong chứng từ bắt buộc trước khi cọc: ${titles}. Vui lòng đối chiếu xong trước khi chốt xưởng.`,
  };
}

export interface BatchConstraints {
  procurementMode: ProcurementMode;
  targetQuantity: number;
  usableInventory: number;
  unitLabel: string;
  expectedSellingPrice: number | null;
  platformFeePercent: number | null;
  maxDepositBudget: number | null;
  contingencyPercent?: number | null;
  requiredDeliveryDate: string | null; // YYYY-MM-DD
  destinationWarehouse?: string | null;
  actualWeightKg?: number | null;
  dimensionsCm?: {
    lengthCm: number;
    widthCm: number;
    heightCm: number;
  } | null;
  freightRateLines?: FreightRateLineInput[];
  documents?: FinalizeDocumentInput[];
  weights: {
    cost: number;
    deposit: number;
    speed: number;
  };
}

export interface QuoteInput {
  id: string;
  supplierName: string;
  sellerType?: 'self_declared' | 'verified' | 'unknown' | null;
  payeeName?: string | null;
  inspectionPlan?: string | null;
  unitPrice: number | null;
  currency?: string;
  fxRate?: number | null;
  fxRateDate?: string | null;
  fxRateSource?: string | null;
  quotedUnit: string | null;
  conversionFactor?: number | null;
  moq: number | null;
  priceTiers: PriceTier[];
  shippingFee: number | null;
  shippingStatus: ConfirmationStatus;
  vatPercent: number | null;
  vatStatus: ConfirmationStatus;
  depositPercent: number | null;
  depositBase: DepositBaseType;
  depositVariants?: DepositVariantInput[];
  costLines?: QuoteCostLineInput[];
  freightRateLines?: FreightRateLineInput[];
  estimatedDeliveryDate: string | null; // YYYY-MM-DD
  leadTimeDays: number | null;
  deliveryStatus: 'confirmed' | 'unconfirmed';
  commercialRiskFlags: CommercialRiskFlag[];
  isReviewedByUser: boolean;
  unconfirmedInferredFields?: string[];
}

export interface TierSweetSpotHint {
  nextTierMinQty: number;
  nextTierUnitPrice: number;
  additionalUnitsNeeded: number;
  unitPriceSavings: number;
  extraCapitalRequired: number;
}

export interface LandedCostRange {
  confirmedTotal: number;
  confirmedPerUnit: number;
  estimatedExtraTotal: number;
  contingencyAmount: number;
  upperBoundTotal: number;
  upperBoundPerUnit: number;
  hasRange: boolean;
}

export type QuoteSortCriteria = 'unit_cost_asc' | 'cash_today_asc' | 'reference_score_desc';

export interface QuoteEvaluationResult {
  quoteId: string;
  supplierName: string;
  // 1. Sản lượng & Bậc giá
  requiredQuantity: number;
  effectiveQuantity: number;
  excessMoqUnits: number;
  appliedUnitPrice: number | null;
  tierSweetSpot: TierSweetSpotHint | null;
  // 2. Chi phí, Trạng thái Chờ xác nhận & Khoảng giá vốn
  isProvisional: boolean;
  confirmationState: 'confirmed' | 'pending_confirmation';
  missingItems: string[];
  goodsCost: number | null;
  buyingAgentFee: number;
  shippingCost: number;
  vatCost: number;
  totalLandedCost: number | null;
  totalKnownCost: number | null;
  landedCostPerUnit: number | null;
  landedCostRange: LandedCostRange | null;
  fxSensitivityRange: {
    lowMinus3PctTotal: number;
    highPlus3PctTotal: number;
  } | null;
  // 3. Kinh tế học đơn hàng (Unit Economics)
  netSellingPricePerUnit: number | null;
  unitGrossProfit: number | null;
  estimatedGrossMarginPercent: number | null;
  totalExpectedProfit: number | null;
  // 4. Vốn đặt cọc, Phải chuyển hôm nay, Còn trả sau & Lệch trần
  depositAmount: number | null;
  cashRequiredToday: number | null;
  remainingPayableLater: number | null;
  capDelta: number | null;
  depositVariants: EvaluatedDepositVariant[];
  freightEvaluation: FreightEvaluationResult | null;
  isDepositProvisional: boolean;
  depositBudgetRatioPercent: number | null;
  depositBudgetExceeded: boolean;
  depositOverBudgetAmount: number | null;
  depositBreakevenUnits: number | null;
  // 5. Tiến độ giao hàng
  daysUntilDeadline: number | null;
  isDeliveryOnTime: boolean | null;
  // 6. Chấm điểm, Rủi ro & Đàm phán
  weightedScore: number | null;
  disqualificationReasons: string[];
  negotiationQuestions: string[];
  negotiationMessageDraft: string;
}

/**
 * Gợi ý bộ trọng số mặc định theo từng Chế độ Đợt nhập hàng
 */
export function getDefaultWeightsForMode(mode: ProcurementMode): {
  cost: number;
  deposit: number;
  speed: number;
} {
  switch (mode) {
    case 'starter_test':
      return { cost: 35, deposit: 50, speed: 15 };
    case 'regular_restock':
      return { cost: 60, deposit: 20, speed: 20 };
    case 'campaign_urgent':
      return { cost: 30, deposit: 20, speed: 50 };
  }
}

/**
 * TC07: Tính số lượng cần nhập = max(0, lượng muốn có - lượng tồn dùng được)
 */
export function calculateRequiredQuantity(targetQuantity: number, usableInventory: number): number {
  const cleanTarget = Number.isFinite(targetQuantity) ? Math.max(0, Math.floor(targetQuantity)) : 0;
  const cleanUsable = Number.isFinite(usableInventory) ? Math.max(0, Math.floor(usableInventory)) : 0;
  return Math.max(0, cleanTarget - cleanUsable);
}

/**
 * Tìm đơn giá áp dụng theo bậc số lượng (Price Tiers) và gợi ý bậc giá tối ưu tiếp theo
 */
export function resolveTieredPrice(
  effectiveQuantity: number,
  baseUnitPrice: number | null,
  priceTiers: PriceTier[]
): { appliedUnitPrice: number | null; tierSweetSpot: TierSweetSpotHint | null } {
  if (!priceTiers || priceTiers.length === 0) {
    return { appliedUnitPrice: baseUnitPrice, tierSweetSpot: null };
  }

  const sortedTiers = [...priceTiers]
    .filter((t) => t.min_qty > 0 && t.unit_price >= 0)
    .sort((a, b) => a.min_qty - b.min_qty);

  if (sortedTiers.length === 0) {
    return { appliedUnitPrice: baseUnitPrice, tierSweetSpot: null };
  }

  let appliedUnitPrice = baseUnitPrice ?? sortedTiers[0].unit_price;
  for (const tier of sortedTiers) {
    if (effectiveQuantity >= tier.min_qty) {
      appliedUnitPrice = tier.unit_price;
    }
  }

  let tierSweetSpot: TierSweetSpotHint | null = null;
  const nextTier = sortedTiers.find(
    (t) => t.min_qty > effectiveQuantity && appliedUnitPrice !== null && t.unit_price < appliedUnitPrice
  );

  if (nextTier && appliedUnitPrice !== null && effectiveQuantity > 0) {
    const additionalUnitsNeeded = nextTier.min_qty - effectiveQuantity;
    if (additionalUnitsNeeded / effectiveQuantity <= 0.35) {
      const currentTotal = effectiveQuantity * appliedUnitPrice;
      const nextTotal = nextTier.min_qty * nextTier.unit_price;
      tierSweetSpot = {
        nextTierMinQty: nextTier.min_qty,
        nextTierUnitPrice: nextTier.unit_price,
        additionalUnitsNeeded,
        unitPriceSavings: appliedUnitPrice - nextTier.unit_price,
        extraCapitalRequired: Math.max(0, nextTotal - currentTotal),
      };
    }
  }

  return { appliedUnitPrice, tierSweetSpot };
}

/**
 * Mục 8.1: Đánh giá danh sách biến thể đặt cọc (Phải chuyển hôm nay, Tổng đã biết, Còn trả sau, Lệch trần)
 */
export function evaluateDepositVariants(input: {
  goodsCost: number | null;
  effectiveQuantity: number;
  shippingCost: number;
  vatCost: number;
  otherKnownCosts?: number;
  maxCashToday: number | null;
  variants: DepositVariantInput[];
}): EvaluatedDepositVariant[] {
  const {
    goodsCost,
    effectiveQuantity,
    shippingCost,
    vatCost,
    otherKnownCosts = 0,
    maxCashToday,
    variants,
  } = input;

  return variants.map((v, idx) => {
    const missingReasons: string[] = [];
    const label =
      v.label?.trim() ||
      (v.depositPercent !== null ? `Cọc ${v.depositPercent}%` : `Phương án cọc #${idx + 1}`);

    const cleanAgentPct =
      v.buyingAgentFeePercent !== null &&
      Number.isFinite(v.buyingAgentFeePercent) &&
      v.buyingAgentFeePercent >= 0
        ? v.buyingAgentFeePercent
        : null;

    const buyingAgentFee =
      goodsCost !== null && cleanAgentPct !== null ? (goodsCost * cleanAgentPct) / 100 : 0;

    const upfrontOtherCosts =
      v.upfrontOtherCosts !== null &&
      v.upfrontOtherCosts !== undefined &&
      Number.isFinite(v.upfrontOtherCosts) &&
      v.upfrontOtherCosts >= 0
        ? v.upfrontOtherCosts
        : 0;

    const totalKnownCost =
      goodsCost !== null
        ? goodsCost + buyingAgentFee + shippingCost + vatCost + otherKnownCosts
        : null;

    const knownCostPerUnit =
      totalKnownCost !== null && effectiveQuantity > 0
        ? totalKnownCost / effectiveQuantity
        : null;

    let depositAmount: number | null = null;
    let isProvisional = false;

    if (v.depositPercent === null || !Number.isFinite(v.depositPercent)) {
      missingReasons.push('Tỷ lệ đặt cọc (%)');
      isProvisional = true;
    } else if (goodsCost !== null && totalKnownCost !== null) {
      if (v.depositBase === 'unconfirmed' && v.depositPercent > 0) {
        missingReasons.push('Cơ sở tính cọc (trên tiền hàng hay tổng đơn)');
        isProvisional = true;
        depositAmount = (totalKnownCost * v.depositPercent) / 100;
      } else if (v.depositBase === 'goods_only') {
        depositAmount = (goodsCost * v.depositPercent) / 100;
      } else {
        depositAmount = (totalKnownCost * v.depositPercent) / 100;
      }
    }

    const collectAgentUpfront = v.collectAgentFeeUpfront !== false;
    const cashRequiredToday =
      depositAmount !== null
        ? depositAmount + (collectAgentUpfront ? buyingAgentFee : 0) + upfrontOtherCosts
        : null;

    const remainingPayableLater =
      totalKnownCost !== null && cashRequiredToday !== null
        ? totalKnownCost - cashRequiredToday
        : null;

    const hasValidCap = maxCashToday !== null && Number.isFinite(maxCashToday) && maxCashToday > 0;
    const capDelta =
      cashRequiredToday !== null && hasValidCap ? cashRequiredToday - maxCashToday : null;
    const exceedsCap = capDelta !== null && capDelta > 0;

    return {
      id: v.id,
      label,
      depositPercent: v.depositPercent,
      depositBase: v.depositBase,
      depositAmount,
      buyingAgentFee,
      upfrontOtherCosts,
      cashRequiredToday,
      totalKnownCost,
      knownCostPerUnit,
      remainingPayableLater,
      capDelta,
      exceedsCap,
      isProvisional,
      missingReasons,
    };
  });
}

/**
 * So sánh 2 biến thể cọc: tiền phải chuyển thêm hôm nay so với tổng chi phí giảm được.
 * Lãi suất quy năm chỉ tính khi người dùng tự nhập daysHeld > 0.
 */
export function compareDepositVariants(
  lowerCashVariant: Pick<EvaluatedDepositVariant, 'cashRequiredToday' | 'totalKnownCost'>,
  higherCashVariant: Pick<EvaluatedDepositVariant, 'cashRequiredToday' | 'totalKnownCost'>,
  daysHeld: number | null = null
): DepositVariantComparison | null {
  if (
    lowerCashVariant.cashRequiredToday === null ||
    lowerCashVariant.totalKnownCost === null ||
    higherCashVariant.cashRequiredToday === null ||
    higherCashVariant.totalKnownCost === null
  ) {
    return null;
  }

  const extraCashToday = higherCashVariant.cashRequiredToday - lowerCashVariant.cashRequiredToday;
  const totalCostSaved = lowerCashVariant.totalKnownCost - higherCashVariant.totalKnownCost;
  const returnOnExtraCashPercent =
    extraCashToday > 0 ? (totalCostSaved / extraCashToday) * 100 : null;
  const annualizedReturnPercent =
    returnOnExtraCashPercent !== null &&
    daysHeld !== null &&
    Number.isFinite(daysHeld) &&
    daysHeld > 0
      ? returnOnExtraCashPercent * (365 / daysHeld)
      : null;

  return {
    extraCashToday,
    totalCostSaved,
    returnOnExtraCashPercent,
    annualizedReturnPercent,
  };
}

/**
 * Quy đổi kích thước chuẩn sang cm và thể tích cm³ (1 inch = 2,54 cm).
 */
export function convertDimensionsToCm(input: {
  length: number;
  width: number;
  height: number;
  unit: DimensionUnit;
}): {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  volumeCm3: number;
} {
  const factor =
    input.unit === 'inch' ? CM_PER_INCH : input.unit === 'm' ? CM_PER_METER : 1;
  const lengthCm = Number((input.length * factor).toFixed(6));
  const widthCm = Number((input.width * factor).toFixed(6));
  const heightCm = Number((input.height * factor).toFixed(6));
  const volumeCm3 = Number((lengthCm * widthCm * heightCm).toFixed(6));

  return {
    lengthCm,
    widthCm,
    heightCm,
    volumeCm3,
  };
}

/**
 * Quy đổi khối lượng chuẩn sang kg (1 lb = 0,45359237 kg).
 */
export function convertWeightToKg(value: number, unit: WeightUnit): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  switch (unit) {
    case 'kg':
      return value;
    case 'g':
      return value / GRAMS_PER_KG;
    case 'lb':
      return Number((value * KG_PER_LB).toFixed(8));
    case 'oz':
      return Number((value * KG_PER_OZ).toFixed(8));
  }
}

export interface FxConversionResult {
  baseVnd: number | null;
  lowMinus3PctVnd: number | null;
  highPlus3PctVnd: number | null;
  missingFx: boolean;
  fxRateDate: string | null;
  fxRateSource: string | null;
  question: string | null;
}

/**
 * Quy đổi ngoại tệ sang VND kèm kịch bản biến động tỷ giá ±3%.
 * Thiếu tỷ giá cho ngoại tệ thì trả null kèm câu hỏi, tuyệt đối không mặc định tỷ giá.
 */
export function convertForeignCurrencyToVnd(input: {
  amount: number | null;
  currency: string | null | undefined;
  fxRate: number | null | undefined;
  fxRateDate?: string | null;
  fxRateSource?: string | null;
}): FxConversionResult {
  const curr = (input.currency ?? 'VND').trim().toUpperCase() || 'VND';
  const fxDate = input.fxRateDate ?? null;
  const fxSource = input.fxRateSource ?? null;

  if (input.amount === null || !Number.isFinite(input.amount)) {
    return {
      baseVnd: null,
      lowMinus3PctVnd: null,
      highPlus3PctVnd: null,
      missingFx: curr !== 'VND' && !(input.fxRate && input.fxRate > 0),
      fxRateDate: fxDate,
      fxRateSource: fxSource,
      question: null,
    };
  }

  if (curr === 'VND') {
    return {
      baseVnd: input.amount,
      lowMinus3PctVnd: input.amount,
      highPlus3PctVnd: input.amount,
      missingFx: false,
      fxRateDate: fxDate,
      fxRateSource: fxSource,
      question: null,
    };
  }

  if (input.fxRate === null || input.fxRate === undefined || !Number.isFinite(input.fxRate) || input.fxRate <= 0) {
    return {
      baseVnd: null,
      lowMinus3PctVnd: null,
      highPlus3PctVnd: null,
      missingFx: true,
      fxRateDate: fxDate,
      fxRateSource: fxSource,
      question: `Nhập tỷ giá quy đổi đồng ${curr} sang VND kèm ngày và nguồn tham chiếu để tính giá vốn.`,
    };
  }

  const baseVnd = input.amount * input.fxRate;
  return {
    baseVnd,
    lowMinus3PctVnd: baseVnd * 0.97,
    highPlus3PctVnd: baseVnd * 1.03,
    missingFx: false,
    fxRateDate: fxDate,
    fxRateSource: fxSource,
    question: null,
  };
}

/**
 * Cân quy đổi = (dài × rộng × cao cm) ÷ hệ số hãng nêu. Không tự mặc định hệ số 6.000.
 */
export function calculateVolumetricWeightKg(input: {
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  divisor: number | null;
}): number | null {
  const { lengthCm, widthCm, heightCm, divisor } = input;
  if (
    lengthCm === null ||
    widthCm === null ||
    heightCm === null ||
    divisor === null ||
    !Number.isFinite(lengthCm) ||
    !Number.isFinite(widthCm) ||
    !Number.isFinite(heightCm) ||
    !Number.isFinite(divisor) ||
    lengthCm <= 0 ||
    widthCm <= 0 ||
    heightCm <= 0 ||
    divisor <= 0
  ) {
    return null;
  }
  return (lengthCm * widthCm * heightCm) / divisor;
}

export function normalizeLocation(loc: string | null | undefined): string {
  return (loc ?? '')
    .trim()
    .toLowerCase()
    .replace(/[.\s]+/g, ' ')
    .trim();
}

/**
 * Chọn bậc cước từ freight_rate_lines, kiểm điểm biên, báo "Ngoài bậc đã chào",
 * loại trừ giá "từ", và giữ 2 kịch bản khi chưa rõ cân thực hay cân quy đổi.
 */
export function evaluateFreightRateLines(input: {
  destination?: string | null;
  actualWeightKg?: number | null;
  dimensionsCm?: { lengthCm: number; widthCm: number; heightCm: number } | null;
  volumeCbm?: number | null;
  goodsValue?: number | null;
  lines: FreightRateLineInput[];
}): FreightEvaluationResult {
  const allLines = input.lines ?? [];
  if (allLines.length === 0) {
    return {
      status: 'no_rates',
      matchedLineId: null,
      appliedWeightKg: null,
      volumetricWeightKg: null,
      freightCost: null,
      scenarios: null,
      message: null,
      question: null,
    };
  }

  const activeLines = allLines.filter((l) => l.status !== 'draft');
  if (activeLines.length === 0) {
    return {
      status: 'no_rates',
      matchedLineId: null,
      appliedWeightKg: null,
      volumetricWeightKg: null,
      freightCost: null,
      scenarios: null,
      message:
        'Biểu cước đang ở trạng thái nháp (chờ rà soát), cần người dùng xác nhận mới đưa vào bộ tính.',
      question: 'Rà soát các bậc cước nháp và bấm Xác nhận trước khi dùng để tính giá.',
    };
  }

  const destNorm = normalizeLocation(input.destination);
  const candidateLines = destNorm
    ? activeLines.filter((l) => normalizeLocation(l.destination) === destNorm)
    : activeLines;

  if (candidateLines.length === 0) {
    return {
      status: 'out_of_tier',
      matchedLineId: null,
      appliedWeightKg: null,
      volumetricWeightKg: null,
      freightCost: null,
      scenarios: null,
      message: `Ngoài bậc đã chào cho tuyến đến "${input.destination}"`,
      question: `Hỏi hãng vận chuyển bảng cước chính thức về "${input.destination}".`,
    };
  }

  const actualKg =
    input.actualWeightKg !== null &&
    input.actualWeightKg !== undefined &&
    Number.isFinite(input.actualWeightKg) &&
    input.actualWeightKg > 0
      ? input.actualWeightKg
      : null;

  const computedCbm =
    input.volumeCbm !== null && input.volumeCbm !== undefined && input.volumeCbm > 0
      ? input.volumeCbm
      : input.dimensionsCm &&
        input.dimensionsCm.lengthCm > 0 &&
        input.dimensionsCm.widthCm > 0 &&
        input.dimensionsCm.heightCm > 0
      ? (input.dimensionsCm.lengthCm *
          input.dimensionsCm.widthCm *
          input.dimensionsCm.heightCm) /
        1_000_000
      : null;

  let hitUnspecifiedBoundary = false;
  let matchedLine: FreightRateLineInput | null = null;
  let matchedVolumetricKg: number | null = null;

  for (const line of candidateLines) {
    const volKg = input.dimensionsCm
      ? calculateVolumetricWeightKg({
          lengthCm: input.dimensionsCm.lengthCm,
          widthCm: input.dimensionsCm.widthCm,
          heightCm: input.dimensionsCm.heightCm,
          divisor: line.volumetricDivisor,
        })
      : null;

    let tierMetric: number | null = null;
    if (line.tierBasis === 'weight_kg') {
      if (line.chargeMethod === 'volumetric_weight') {
        tierMetric = volKg ?? actualKg;
      } else if (line.chargeMethod === 'chargeable_max') {
        tierMetric =
          actualKg !== null && volKg !== null ? Math.max(actualKg, volKg) : actualKg ?? volKg;
      } else {
        tierMetric = actualKg ?? volKg;
      }
    } else if (line.tierBasis === 'volume_cbm') {
      tierMetric = computedCbm;
    } else if (line.tierBasis === 'goods_value') {
      tierMetric = input.goodsValue ?? null;
    }

    if (tierMetric === null) {
      return {
        status: 'missing_shipment_metrics',
        matchedLineId: null,
        appliedWeightKg: null,
        volumetricWeightKg: volKg,
        freightCost: null,
        scenarios: null,
        message: 'Chưa nhập số cân hoặc kích thước kiện hàng để tra biểu cước',
        question: 'Xác nhận tổng cân nặng thực tế và kích thước đóng kiện của lô hàng.',
      };
    }

    const minV = line.minValue;
    const maxV = line.maxValue;
    const isAtMin = tierMetric === minV;
    const isAtMax = maxV !== null && tierMetric === maxV;
    const strictlyInside = tierMetric > minV && (maxV === null || tierMetric < maxV);

    if (strictlyInside) {
      matchedLine = line;
      matchedVolumetricKg = volKg;
      break;
    }

    if (isAtMin || isAtMax) {
      if (line.boundaryRule === 'both_inclusive') {
        matchedLine = line;
        matchedVolumetricKg = volKg;
        break;
      }
      if (line.boundaryRule === 'min_inclusive_max_exclusive' && isAtMin) {
        matchedLine = line;
        matchedVolumetricKg = volKg;
        break;
      }
      if (line.boundaryRule === 'min_exclusive_max_inclusive' && isAtMax) {
        matchedLine = line;
        matchedVolumetricKg = volKg;
        break;
      }
      if (line.boundaryRule === 'unspecified') {
        hitUnspecifiedBoundary = true;
      }
    }
  }

  if (!matchedLine) {
    if (hitUnspecifiedBoundary) {
      return {
        status: 'boundary_confirmation_required',
        matchedLineId: null,
        appliedWeightKg: actualKg,
        volumetricWeightKg: null,
        freightCost: null,
        scenarios: null,
        message: 'Chạm điểm biên bậc cước — cần xác nhận quy tắc biên',
        question:
          'Lô hàng rơi đúng vào điểm biên giữa các bậc cước; cần hỏi hãng vận chuyển áp dụng đơn giá bậc trên hay bậc dưới.',
      };
    }
    return {
      status: 'out_of_tier',
      matchedLineId: null,
      appliedWeightKg: actualKg,
      volumetricWeightKg: null,
      freightCost: null,
      scenarios: null,
      message: 'Ngoài bậc đã chào',
      question: 'Mức cân nặng/thể tích hiện tại nằm ngoài bậc cước đã chào; cần hỏi hãng báo đơn giá riêng.',
    };
  }

  // Cước "từ" chỉ là lời chào, không vào tổng
  if (matchedLine.isFromPrice || matchedLine.unitRate === null) {
    return {
      status: 'from_price_excluded',
      matchedLineId: matchedLine.id,
      appliedWeightKg: actualKg,
      volumetricWeightKg: matchedVolumetricKg,
      freightCost: null,
      scenarios: null,
      message: 'Giá cước "từ" chỉ là lời chào tham khảo, không cộng vào tổng đã biết',
      question: `Xác nhận với ${matchedLine.carrierName} đơn giá cước chính thức về ${matchedLine.destination} (thay cho mức chào "từ").`,
    };
  }

  const fxMultiplier =
    matchedLine.currency && matchedLine.currency !== 'VND'
      ? matchedLine.fxRate && matchedLine.fxRate > 0
        ? matchedLine.fxRate
        : null
      : 1;

  if (fxMultiplier === null) {
    return {
      status: 'missing_shipment_metrics',
      matchedLineId: matchedLine.id,
      appliedWeightKg: actualKg,
      volumetricWeightKg: matchedVolumetricKg,
      freightCost: null,
      scenarios: null,
      message: `Chưa nhập tỷ giá cho đồng ${matchedLine.currency} trên dòng cước`,
      question: `Nhập tỷ giá quy đổi ${matchedLine.currency} sang VND để tính cước.`,
    };
  }

  const rateVnd = matchedLine.unitRate * fxMultiplier;

  // Chưa rõ hãng lấy cân thực hay cân quy đổi -> hiện 2 kịch bản kèm câu hỏi, không đoán
  if (matchedLine.chargeMethod === 'unknown') {
    if (actualKg !== null && matchedVolumetricKg !== null) {
      return {
        status: 'ambiguous_weight_basis',
        matchedLineId: matchedLine.id,
        appliedWeightKg: null,
        volumetricWeightKg: matchedVolumetricKg,
        freightCost: null,
        scenarios: {
          actualWeight: {
            weightKg: actualKg,
            freightCost: actualKg * rateVnd,
          },
          volumetricWeight: {
            weightKg: matchedVolumetricKg,
            freightCost: matchedVolumetricKg * rateVnd,
          },
        },
        message: 'Chưa rõ hãng tính theo cân thực hay cân quy đổi — hiển thị cả hai kịch bản',
        question: `Xác nhận ${matchedLine.carrierName} tính cước theo cân nặng thực tế (${actualKg} kg) hay cân quy đổi thể tích (${matchedVolumetricKg} kg)?`,
      };
    }
    return {
      status: 'ambiguous_weight_basis',
      matchedLineId: matchedLine.id,
      appliedWeightKg: null,
      volumetricWeightKg: matchedVolumetricKg,
      freightCost: null,
      scenarios: null,
      message: 'Chưa rõ quy tắc tính cân nặng của hãng vận chuyển',
      question: `Hỏi ${matchedLine.carrierName} quy tắc tính cân thực tế hay cân quy đổi và hệ số chia thể tích.`,
    };
  }

  if (matchedLine.chargeMethod === 'per_cbm') {
    if (computedCbm === null) {
      return {
        status: 'missing_shipment_metrics',
        matchedLineId: matchedLine.id,
        appliedWeightKg: actualKg,
        volumetricWeightKg: matchedVolumetricKg,
        freightCost: null,
        scenarios: null,
        message: 'Chưa có số khối (m³) để tính cước theo m³',
        question: 'Xác nhận kích thước kiện hàng hoặc tổng số m³ của lô hàng.',
      };
    }
    return {
      status: 'matched',
      matchedLineId: matchedLine.id,
      appliedWeightKg: actualKg,
      volumetricWeightKg: matchedVolumetricKg,
      freightCost: computedCbm * rateVnd,
      scenarios: null,
      message: null,
      question: null,
    };
  }

  let appliedKg: number | null = null;
  if (
    matchedLine.chargeMethod === 'actual_weight' ||
    matchedLine.chargeMethod === 'weight_no_volumetric'
  ) {
    appliedKg = actualKg;
  } else if (matchedLine.chargeMethod === 'volumetric_weight') {
    appliedKg = matchedVolumetricKg;
  } else if (matchedLine.chargeMethod === 'chargeable_max') {
    if (actualKg !== null && matchedVolumetricKg !== null) {
      appliedKg = Math.max(actualKg, matchedVolumetricKg);
    } else {
      appliedKg = null;
    }
  }

  if (appliedKg === null) {
    return {
      status: 'missing_shipment_metrics',
      matchedLineId: matchedLine.id,
      appliedWeightKg: null,
      volumetricWeightKg: matchedVolumetricKg,
      freightCost: null,
      scenarios: null,
      message: 'Thiếu số cân thực tế hoặc kích thước quy đổi để áp dụng dòng cước',
      question: 'Bổ sung cân nặng thực tế và kích thước kiện hàng để tính cước chính xác.',
    };
  }

  return {
    status: 'matched',
    matchedLineId: matchedLine.id,
    appliedWeightKg: appliedKg,
    volumetricWeightKg: matchedVolumetricKg,
    freightCost: appliedKg * rateVnd,
    scenarios: null,
    message: null,
    question: null,
  };
}

/**
 * Cộng hợp danh sách dòng chi phí (quote_cost_lines):
 * - included_in_total: không cộng lần hai
 * - isFromPrice: không cộng vào tổng
 * - certainty === 'inferred' chưa được người dùng xác nhận: không vào phép tính (Luật D)
 */
export function aggregateQuoteCostLines(input: {
  lines: QuoteCostLineInput[];
  effectiveQuantity: number;
  goodsCost: number | null;
  actualWeightKg?: number | null;
  volumeCbm?: number | null;
}): AggregatedCostLinesResult {
  let confirmedExtraCosts = 0;
  let estimatedExtraCosts = 0;
  let upfrontExtraCosts = 0;
  const missingItems: string[] = [];
  const questions: string[] = [];

  for (const line of input.lines) {
    if (line.status === 'included_in_total' || line.payer === 'seller') {
      continue;
    }

    if (line.isFromPrice) {
      missingItems.push(`${line.label} (giá chào "từ")`);
      questions.push(`Chốt mức phí chính thức cho khoản "${line.label}" thay cho giá chào "từ"`);
      continue;
    }

    if (line.certainty === 'inferred' && !line.confirmedByUser) {
      missingItems.push(`${line.label} (chờ xác nhận suy luận)`);
      questions.push(`Xác nhận lại con số khoản "${line.label}" trước khi đưa vào tổng giá vốn`);
      continue;
    }

    if (line.status === 'unconfirmed') {
      missingItems.push(line.label);
      questions.push(`Xác nhận chi phí khoản "${line.label}"`);
      continue;
    }

    const fx =
      line.currency && line.currency !== 'VND'
        ? line.fxRate && line.fxRate > 0
          ? line.fxRate
          : null
        : 1;

    if (fx === null) {
      missingItems.push(`Tỷ giá cho "${line.label}" (${line.currency})`);
      continue;
    }

    let computedVnd: number | null = null;
    if (line.calcMethod === 'fixed_total' && line.amount !== null) {
      computedVnd = line.amount * fx;
    } else if (line.calcMethod === 'per_unit' && line.amount !== null) {
      computedVnd = line.amount * input.effectiveQuantity * fx;
    } else if (
      line.calcMethod === 'percent_of_goods' &&
      line.ratePercent !== null &&
      input.goodsCost !== null
    ) {
      computedVnd = (input.goodsCost * line.ratePercent) / 100;
    } else if (
      line.calcMethod === 'per_kg' &&
      line.amount !== null &&
      input.actualWeightKg !== null &&
      input.actualWeightKg !== undefined
    ) {
      computedVnd = line.amount * input.actualWeightKg * fx;
    } else if (
      line.calcMethod === 'per_cbm' &&
      line.amount !== null &&
      input.volumeCbm !== null &&
      input.volumeCbm !== undefined
    ) {
      computedVnd = line.amount * input.volumeCbm * fx;
    }

    if (computedVnd === null) {
      missingItems.push(line.label);
      continue;
    }

    if (line.status === 'confirmed') {
      confirmedExtraCosts += computedVnd;
      if (line.collectTiming === 'upfront') {
        upfrontExtraCosts += computedVnd;
      }
    } else if (line.status === 'estimated') {
      estimatedExtraCosts += computedVnd;
    }
  }

  return {
    confirmedExtraCosts,
    estimatedExtraCosts,
    upfrontExtraCosts,
    missingItems,
    questions,
  };
}

/**
 * Hàm chính đánh giá và xếp hạng toàn bộ báo giá trong một Đợt nhập hàng
 */
export function evaluateBatchQuotes(
  batch: BatchConstraints,
  quotes: QuoteInput[]
): QuoteEvaluationResult[] {
  const requiredQuantity = calculateRequiredQuantity(batch.targetQuantity, batch.usableInventory);

  const preliminary = quotes.map((q) => {
    const missingItems: string[] = [];
    if (q.unconfirmedInferredFields && q.unconfirmedInferredFields.length > 0) {
      for (const inf of q.unconfirmedInferredFields) {
        missingItems.push(inf);
      }
    }
    const disqualificationReasons: string[] = [];
    const negotiationQuestions: string[] = [];

    const effectiveMoq = q.moq && q.moq > 0 ? q.moq : 1;
    const effectiveQuantity = requiredQuantity > 0 ? Math.max(requiredQuantity, effectiveMoq) : effectiveMoq;
    const excessMoqUnits = requiredQuantity > 0 ? Math.max(0, effectiveQuantity - requiredQuantity) : 0;

    if (excessMoqUnits > 0) {
      negotiationQuestions.push(
        `Hỗ trợ giảm mức mua tối thiểu (MOQ) từ ${effectiveMoq} xuống ${requiredQuantity} ${batch.unitLabel} để phù hợp nhu cầu đợt này`
      );
    }

    const { appliedUnitPrice, tierSweetSpot } = resolveTieredPrice(
      effectiveQuantity,
      q.unitPrice,
      q.priceTiers
    );

    if (appliedUnitPrice === null || appliedUnitPrice < 0) {
      missingItems.push('Đơn giá');
      negotiationQuestions.push(`Báo đơn giá chính thức cho mức số lượng ${effectiveQuantity} ${batch.unitLabel}`);
    }

    const hasConversionFactor =
      q.conversionFactor !== null &&
      q.conversionFactor !== undefined &&
      Number.isFinite(q.conversionFactor) &&
      q.conversionFactor > 0;

    if (
      q.quotedUnit &&
      batch.unitLabel &&
      q.quotedUnit.trim().toLowerCase() !== batch.unitLabel.trim().toLowerCase() &&
      !hasConversionFactor
    ) {
      missingItems.push(`Quy đổi đơn vị (${q.quotedUnit} -> ${batch.unitLabel})`);
      negotiationQuestions.push(`Xác nhận tỷ lệ quy đổi chính xác giữa "${q.quotedUnit}" và "${batch.unitLabel}"`);
    }

    const perBaseUnitRawPrice =
      appliedUnitPrice !== null
        ? hasConversionFactor
          ? appliedUnitPrice / q.conversionFactor!
          : appliedUnitPrice
        : null;

    const quoteCurrency = (q.currency ?? 'VND').trim().toUpperCase() || 'VND';
    const rawGoodsOriginal =
      perBaseUnitRawPrice !== null ? perBaseUnitRawPrice * effectiveQuantity : null;
    const fxConv = convertForeignCurrencyToVnd({
      amount: rawGoodsOriginal,
      currency: quoteCurrency,
      fxRate: q.fxRate,
      fxRateDate: q.fxRateDate,
      fxRateSource: q.fxRateSource,
    });
    if (fxConv.missingFx) {
      missingItems.push(`Tỷ giá ${quoteCurrency} -> VND`);
      if (fxConv.question) negotiationQuestions.push(fxConv.question);
    }
    const goodsCost = fxConv.baseVnd;

    // Ưu tiên biểu cước riêng của báo giá; bỏ qua biểu cước chung của đợt khi báo giá nội địa (VND) đã bao gồm phí giao hàng
    const hasQuoteFreightLines = Boolean(q.freightRateLines && q.freightRateLines.length > 0);
    const quoteIncludesWarehouseDelivery =
      q.shippingStatus === 'included' && quoteCurrency === 'VND';
    const activeFreightLines = hasQuoteFreightLines
      ? q.freightRateLines!
      : quoteIncludesWarehouseDelivery
        ? []
        : batch.freightRateLines ?? [];

    let freightEvaluation: FreightEvaluationResult | null = null;
    let shippingCost = 0;

    if (activeFreightLines.length > 0) {
      freightEvaluation = evaluateFreightRateLines({
        destination: batch.destinationWarehouse ?? null,
        actualWeightKg: batch.actualWeightKg ?? null,
        dimensionsCm: batch.dimensionsCm ?? null,
        goodsValue: goodsCost,
        lines: activeFreightLines,
      });
      if (freightEvaluation.status === 'matched' && freightEvaluation.freightCost !== null) {
        shippingCost = freightEvaluation.freightCost;
      } else {
        if (freightEvaluation.message) {
          missingItems.push(`Cước vận chuyển (${freightEvaluation.message})`);
        }
        if (freightEvaluation.question) {
          negotiationQuestions.push(freightEvaluation.question);
        }
      }
    } else if (q.shippingStatus === 'unconfirmed') {
      missingItems.push('Phí giao hàng');
      negotiationQuestions.push(
        `Chốt phí vận chuyển trọn gói về kho shop cho đơn ${effectiveQuantity} ${batch.unitLabel}`
      );
    } else if (q.shippingStatus === 'confirmed' && q.shippingFee !== null) {
      shippingCost = q.shippingFee;
    }

    // Cộng hợp các dòng chi phí bổ sung (quote_cost_lines)
    const costLinesSummary = aggregateQuoteCostLines({
      lines: q.costLines ?? [],
      effectiveQuantity,
      goodsCost,
      actualWeightKg: batch.actualWeightKg ?? null,
    });
    for (const mi of costLinesSummary.missingItems) {
      if (!missingItems.includes(mi)) missingItems.push(mi);
    }
    for (const cq of costLinesSummary.questions) {
      negotiationQuestions.push(cq);
    }

    // Thuế VAT
    let vatCost = 0;
    if (q.vatStatus === 'unconfirmed') {
      missingItems.push('Thuế VAT');
      negotiationQuestions.push('Xác nhận giá báo đã bao gồm thuế VAT hay chưa');
    } else if (q.vatStatus === 'confirmed' && q.vatPercent !== null && goodsCost !== null) {
      vatCost = ((goodsCost + shippingCost) * q.vatPercent) / 100;
    }

    const variantInputs: DepositVariantInput[] =
      q.depositVariants && q.depositVariants.length > 0
        ? q.depositVariants.map((v) => ({
            ...v,
            upfrontOtherCosts: (v.upfrontOtherCosts ?? 0) + costLinesSummary.upfrontExtraCosts,
          }))
        : [
            {
              id: 'primary',
              depositPercent: q.depositPercent,
              depositBase: q.depositBase,
              buyingAgentFeePercent: null,
              collectAgentFeeUpfront: true,
              upfrontOtherCosts: costLinesSummary.upfrontExtraCosts,
            },
          ];

    const evaluatedVariants = evaluateDepositVariants({
      goodsCost,
      effectiveQuantity,
      shippingCost,
      vatCost,
      otherKnownCosts: costLinesSummary.confirmedExtraCosts,
      maxCashToday: batch.maxDepositBudget,
      variants: variantInputs,
    });

    // Mặc định hiển thị theo phương án đặt cọc gốc (biến thể đầu tiên); người dùng vẫn chọn xem biến thể khác trên thẻ
    const primaryVariant = evaluatedVariants[0];

    const buyingAgentFee = primaryVariant?.buyingAgentFee ?? 0;
    const totalKnownCost = primaryVariant?.totalKnownCost ?? null;
    const totalLandedCost = totalKnownCost;
    const landedCostPerUnit = primaryVariant?.knownCostPerUnit ?? null;
    const depositAmount = primaryVariant?.depositAmount ?? null;
    const cashRequiredToday = primaryVariant?.cashRequiredToday ?? null;
    const remainingPayableLater = primaryVariant?.remainingPayableLater ?? null;
    const capDelta = primaryVariant?.capDelta ?? null;
    const isDepositProvisional = primaryVariant?.isProvisional ?? true;

    if (primaryVariant) {
      for (const reason of primaryVariant.missingReasons) {
        if (!missingItems.includes(reason)) {
          missingItems.push(reason);
        }
      }
      if (primaryVariant.depositPercent === null) {
        negotiationQuestions.push('Xác nhận tỷ lệ đặt cọc trước khi giao hàng');
      } else if (primaryVariant.depositBase === 'unconfirmed' && primaryVariant.depositPercent > 0) {
        negotiationQuestions.push(
          `Xác nhận mức cọc ${primaryVariant.depositPercent}% tính trên tiền hàng hay trên tổng thanh toán`
        );
      }
    }

    // Kiểm tra trần số tiền tối đa có thể chuyển hôm nay (theo cashRequiredToday)
    let depositBudgetRatioPercent: number | null = null;
    let depositBudgetExceeded = false;
    let depositOverBudgetAmount: number | null = null;

    if (batch.maxDepositBudget !== null && batch.maxDepositBudget > 0 && cashRequiredToday !== null) {
      depositBudgetRatioPercent = (cashRequiredToday / batch.maxDepositBudget) * 100;
      if (cashRequiredToday > batch.maxDepositBudget) {
        depositBudgetExceeded = true;
        depositOverBudgetAmount = cashRequiredToday - batch.maxDepositBudget;
        const targetPercent =
          totalLandedCost && totalLandedCost > 0
            ? Math.floor((batch.maxDepositBudget / totalLandedCost) * 100)
            : 0;
        disqualificationReasons.push(
          `Phải chuyển hôm nay (${formatVND(cashRequiredToday)}) vượt trần chuyển hôm nay ${formatVND(depositOverBudgetAmount)}`
        );
        negotiationQuestions.push(
          `Hỗ trợ giảm mức chuyển trước xuống khoảng ${targetPercent}% (tối đa ${formatVND(batch.maxDepositBudget)}) để vừa khả năng chuyển hôm nay của shop`
        );
      }
    }

    // Kinh tế học đơn hàng (Unit Economics)
    let netSellingPricePerUnit: number | null = null;
    let unitGrossProfit: number | null = null;
    let estimatedGrossMarginPercent: number | null = null;
    let totalExpectedProfit: number | null = null;
    let depositBreakevenUnits: number | null = null;

    if (
      batch.expectedSellingPrice !== null &&
      batch.expectedSellingPrice > 0 &&
      batch.platformFeePercent !== null &&
      Number.isFinite(batch.platformFeePercent)
    ) {
      netSellingPricePerUnit = batch.expectedSellingPrice * (1 - batch.platformFeePercent / 100);
      if (landedCostPerUnit !== null) {
        unitGrossProfit = netSellingPricePerUnit - landedCostPerUnit;
        estimatedGrossMarginPercent = (unitGrossProfit / batch.expectedSellingPrice) * 100;
        totalExpectedProfit = unitGrossProfit * requiredQuantity;
        if (unitGrossProfit <= 0) {
          disqualificationReasons.push('Giá vốn thực tế/SP cao hơn doanh thu thuần sau phí sàn (Biên lợi nhuận âm)');
        }
      }
      if (depositAmount !== null && netSellingPricePerUnit > 0) {
        depositBreakevenUnits = Math.ceil(depositAmount / netSellingPricePerUnit);
      }
    }

    // Kiểm tra thời hạn giao hàng
    let daysUntilDeadline: number | null = null;
    let isDeliveryOnTime: boolean | null = null;

    if (q.deliveryStatus === 'unconfirmed' || !q.estimatedDeliveryDate) {
      missingItems.push('Ngày giao hàng cam kết');
      negotiationQuestions.push(
        batch.requiredDeliveryDate
          ? `Xác nhận cam kết hàng về kho shop trước ngày ${batch.requiredDeliveryDate}`
          : 'Xác nhận thời gian giao hàng dự kiến sau khi đặt cọc'
      );
    } else if (batch.requiredDeliveryDate) {
      const deadlineMs = new Date(batch.requiredDeliveryDate).getTime();
      const deliveryMs = new Date(q.estimatedDeliveryDate).getTime();
      daysUntilDeadline = Math.floor((deadlineMs - deliveryMs) / (1000 * 60 * 60 * 24));
      isDeliveryOnTime = daysUntilDeadline >= 0;
      if (!isDeliveryOnTime) {
        disqualificationReasons.push(
          `Giao hàng dự kiến (${q.estimatedDeliveryDate}) trễ ${Math.abs(daysUntilDeadline)} ngày so với hạn cần nhận (${batch.requiredDeliveryDate})`
        );
        negotiationQuestions.push(
          `Rút ngắn thời gian giao hàng sớm hơn ${Math.abs(daysUntilDeadline)} ngày để kịp lịch ngày ${batch.requiredDeliveryDate}`
        );
      }
    }

    // Đưa các gợi ý từ cảnh báo rủi ro điều khoản thương mại vào câu hỏi đàm phán
    if (q.commercialRiskFlags && q.commercialRiskFlags.length > 0) {
      for (const risk of q.commercialRiskFlags) {
        if (risk.negotiation_tip) {
          negotiationQuestions.push(risk.negotiation_tip);
        }
      }
    }

    // Nếu có chứng từ bắt buộc trước khi cọc chưa đối chiếu xong -> giữ Chờ xác nhận
    if (batch.documents && batch.documents.length > 0) {
      const readiness = evaluateFinalizeReadiness({
        documents: batch.documents,
        quoteId: q.id,
      });
      if (!readiness.canFinalize) {
        for (const blockingDoc of readiness.blockingDocuments) {
          missingItems.push(`Chứng từ bắt buộc trước cọc: ${blockingDoc.title}`);
        }
      }
    }

    const isProvisional = missingItems.length > 0 || !q.isReviewedByUser;
    const confirmationState: 'confirmed' | 'pending_confirmation' = isProvisional
      ? 'pending_confirmation'
      : 'confirmed';

    const contingencyPct =
      batch.contingencyPercent !== null &&
      batch.contingencyPercent !== undefined &&
      Number.isFinite(batch.contingencyPercent) &&
      batch.contingencyPercent > 0
        ? Math.min(100, batch.contingencyPercent)
        : 0;

    let landedCostRange: LandedCostRange | null = null;
    if (totalKnownCost !== null && landedCostPerUnit !== null && effectiveQuantity > 0) {
      const estimatedExtraTotal = costLinesSummary.estimatedExtraCosts;
      const basePlusEstimated = totalKnownCost + estimatedExtraTotal;
      const contingencyAmount = (basePlusEstimated * contingencyPct) / 100;
      const upperBoundTotal = basePlusEstimated + contingencyAmount;
      const upperBoundPerUnit = upperBoundTotal / effectiveQuantity;
      landedCostRange = {
        confirmedTotal: totalKnownCost,
        confirmedPerUnit: landedCostPerUnit,
        estimatedExtraTotal,
        contingencyAmount,
        upperBoundTotal,
        upperBoundPerUnit,
        hasRange: estimatedExtraTotal > 0 || contingencyAmount > 0,
      };
    }

    const negotiationMessageDraft = buildNegotiationMessage(
      q.supplierName,
      effectiveQuantity,
      batch.unitLabel,
      negotiationQuestions
    );

    const fxSensitivityRange =
      quoteCurrency !== 'VND' &&
      totalKnownCost !== null &&
      goodsCost !== null &&
      fxConv.lowMinus3PctVnd !== null &&
      fxConv.highPlus3PctVnd !== null
        ? {
            lowMinus3PctTotal: totalKnownCost - goodsCost + fxConv.lowMinus3PctVnd,
            highPlus3PctTotal: totalKnownCost - goodsCost + fxConv.highPlus3PctVnd,
          }
        : null;

    return {
      quoteId: q.id,
      supplierName: q.supplierName,
      requiredQuantity,
      effectiveQuantity,
      excessMoqUnits,
      appliedUnitPrice,
      tierSweetSpot,
      isProvisional,
      confirmationState,
      missingItems,
      goodsCost,
      buyingAgentFee,
      shippingCost,
      vatCost,
      totalLandedCost,
      totalKnownCost,
      landedCostPerUnit,
      landedCostRange,
      fxSensitivityRange,
      netSellingPricePerUnit,
      unitGrossProfit,
      estimatedGrossMarginPercent,
      totalExpectedProfit,
      depositAmount,
      cashRequiredToday,
      remainingPayableLater,
      capDelta,
      depositVariants: evaluatedVariants,
      freightEvaluation,
      isDepositProvisional,
      depositBudgetRatioPercent,
      depositBudgetExceeded,
      depositOverBudgetAmount,
      depositBreakevenUnits,
      daysUntilDeadline,
      isDeliveryOnTime,
      deliveryConfirmedWithoutDeadline:
        q.deliveryStatus === 'confirmed' && Boolean(q.estimatedDeliveryDate) && !batch.requiredDeliveryDate,
      weightedScore: null as number | null,
      disqualificationReasons,
      negotiationQuestions,
      negotiationMessageDraft,
    };
  });

  // Bước 2: Chấm điểm tham khảo tương đối (không trừ hệ số phạt tạm tính, ẩn mặc định trên giao diện)
  const validUnitCosts = preliminary
    .map((r) => r.landedCostPerUnit)
    .filter((v): v is number => v !== null && v > 0);
  const validDeposits = preliminary
    .map((r) => r.cashRequiredToday)
    .filter((v): v is number => v !== null && v >= 0);

  const minUnitCost = validUnitCosts.length > 0 ? Math.min(...validUnitCosts) : null;
  const maxUnitCost = validUnitCosts.length > 0 ? Math.max(...validUnitCosts) : null;
  const minDeposit = validDeposits.length > 0 ? Math.min(...validDeposits) : null;
  const maxDeposit = validDeposits.length > 0 ? Math.max(...validDeposits) : null;

  const totalWeight =
    Math.max(0, batch.weights.cost) +
      Math.max(0, batch.weights.deposit) +
      Math.max(0, batch.weights.speed) || 100;

  const wCost = Math.max(0, batch.weights.cost) / totalWeight;
  const wDeposit = Math.max(0, batch.weights.deposit) / totalWeight;
  const wSpeed = Math.max(0, batch.weights.speed) / totalWeight;

  return preliminary.map((res) => {
    const { deliveryConfirmedWithoutDeadline, ...cleanRes } = res;
    if (cleanRes.landedCostPerUnit === null) {
      return cleanRes;
    }

    let costScore = 100;
    if (minUnitCost !== null && maxUnitCost !== null && maxUnitCost > minUnitCost) {
      costScore = ((maxUnitCost - cleanRes.landedCostPerUnit) / (maxUnitCost - minUnitCost)) * 100;
    }

    let depositScore = 100;
    if (cleanRes.cashRequiredToday !== null && minDeposit !== null && maxDeposit !== null) {
      depositScore =
        maxDeposit > minDeposit
          ? ((maxDeposit - cleanRes.cashRequiredToday) / (maxDeposit - minDeposit)) * 100
          : 100;
      if (cleanRes.depositBudgetExceeded) {
        depositScore = Math.max(0, depositScore - 40);
      }
    } else if (cleanRes.cashRequiredToday === null) {
      depositScore = 50;
    }

    let speedScore = deliveryConfirmedWithoutDeadline ? 100 : 50;
    if (cleanRes.daysUntilDeadline !== null) {
      if (cleanRes.daysUntilDeadline >= 0) {
        speedScore = Math.min(100, 80 + cleanRes.daysUntilDeadline * 4);
      } else {
        speedScore = Math.max(0, 35 + cleanRes.daysUntilDeadline * 15);
      }
    }

    const rawScore = costScore * wCost + depositScore * wDeposit + speedScore * wSpeed;

    return {
      ...cleanRes,
      weightedScore: Math.round(rawScore * 10) / 10,
    };
  });
}

/**
 * Sắp xếp phương án (Mục 7C & 1A.6):
 * - Phương án "Chờ xác nhận" luôn nằm nhóm riêng sau nhóm đủ xác nhận
 * - Mặc định sắp theo chi phí trên sản phẩm tăng dần, đổi được sang tiền phải chuyển hôm nay tăng dần
 */
export function sortEvaluatedQuotes(
  results: QuoteEvaluationResult[],
  criteria: QuoteSortCriteria = 'unit_cost_asc'
): QuoteEvaluationResult[] {
  const numAsc = (a: number | null, b: number | null): number => {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return a - b;
  };
  const numDesc = (a: number | null, b: number | null): number => {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return b - a;
  };

  return [...results].sort((a, b) => {
    const groupA = a.confirmationState === 'confirmed' ? 0 : 1;
    const groupB = b.confirmationState === 'confirmed' ? 0 : 1;
    if (groupA !== groupB) return groupA - groupB;

    if (criteria === 'cash_today_asc') {
      const diff = numAsc(a.cashRequiredToday, b.cashRequiredToday);
      return diff !== 0 ? diff : numAsc(a.landedCostPerUnit, b.landedCostPerUnit);
    }
    if (criteria === 'reference_score_desc') {
      const diff = numDesc(a.weightedScore, b.weightedScore);
      return diff !== 0 ? diff : numAsc(a.landedCostPerUnit, b.landedCostPerUnit);
    }
    const diff = numAsc(a.landedCostPerUnit, b.landedCostPerUnit);
    return diff !== 0 ? diff : numAsc(a.cashRequiredToday, b.cashRequiredToday);
  });
}

function buildNegotiationMessage(
  supplierName: string,
  quantity: number,
  unitLabel: string,
  questions: string[]
): string {
  if (questions.length === 0) {
    return `Chào ${supplierName}, bên mình đã xem kỹ báo giá cho đơn hàng ${quantity} ${unitLabel}. Các điều khoản và chi phí đều đã rõ ràng, bên mình sẽ tiến hành xác nhận đơn sớm nhé.`;
  }
  const lines = questions.map((q, idx) => `${idx + 1}. ${q}`).join('\n');
  return `Chào ${supplierName}, bên mình đang rà soát báo giá để lên đơn ${quantity} ${unitLabel} với bên bạn. Để bên mình chốt phương án và chuyển cọc sớm, nhờ bạn xác nhận hoặc hỗ trợ thêm giúp mình các thông tin sau nhé:\n${lines}\nCảm ơn bạn nhiều!`;
}

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' đ';
}

export interface QuickLandedCostInput {
  unitPrice: number | null;
  quantity: number | null;
  shippingFee: number | null;
  vatPercent: number | null;
}

export interface QuickLandedCostOutput {
  goodsCost: number;
  shippingCost: number;
  vatCost: number;
  totalLandedCost: number;
  landedCostPerUnit: number;
  missingComponents: string[];
}

/**
 * Máy tính nhanh giá vốn từ số do người dùng nhập; thiếu đơn giá hoặc số lượng thì trả null, không đoán.
 */
export function calculateQuickLandedCost(input: QuickLandedCostInput): QuickLandedCostOutput | null {
  if (
    input.unitPrice === null ||
    !Number.isFinite(input.unitPrice) ||
    input.unitPrice < 0 ||
    input.quantity === null ||
    !Number.isFinite(input.quantity) ||
    input.quantity <= 0
  ) {
    return null;
  }

  const qty = Math.floor(input.quantity);
  if (qty <= 0) return null;

  const missingComponents: string[] = [];
  const goodsCost = input.unitPrice * qty;

  let shippingCost = 0;
  if (input.shippingFee !== null && Number.isFinite(input.shippingFee) && input.shippingFee >= 0) {
    shippingCost = input.shippingFee;
  } else {
    missingComponents.push('phí giao hàng');
  }

  let vatCost = 0;
  if (input.vatPercent !== null && Number.isFinite(input.vatPercent) && input.vatPercent >= 0) {
    const clampedVat = Math.min(100, input.vatPercent);
    vatCost = ((goodsCost + shippingCost) * clampedVat) / 100;
  } else {
    missingComponents.push('thuế VAT');
  }

  const totalLandedCost = goodsCost + shippingCost + vatCost;
  const landedCostPerUnit = totalLandedCost / qty;

  return {
    goodsCost,
    shippingCost,
    vatCost,
    totalLandedCost,
    landedCostPerUnit,
    missingComponents,
  };
}

// ============================================================================
// 1A.4 — DÒNG PHÍ BÁN CÙNG CƠ SỞ, TRẦN GIÁ VỐN & MÁY TÍNH NHANH (CHẾ ĐỘ CƠ BẢN)
// ============================================================================

export type SellingFeeBasis =
  | 'listed_price'
  | 'customer_paid'
  | 'settlement_amount'
  | 'fixed_per_order';

export interface SellingFeeLineInput {
  id: string;
  label: string;
  basis: SellingFeeBasis;
  ratePercent?: number | null;
  fixedAmount?: number | null;
  orderSharePercent?: number | null;
  payer?: 'shop' | 'customer' | 'platform';
  status?: 'confirmed' | 'estimated' | 'unconfirmed';
  sourceRef?: string | null;
}

export interface SellingFeeEvaluationResult {
  totalShopSellingFee: number | null;
  groupedPercentByBasis: {
    listed_price: number;
    customer_paid: number;
    settlement_amount: number;
  };
  missingBases: SellingFeeBasis[];
  questions: string[];
}

/**
 * Tính tổng chi phí bán mà shop chịu từ danh sách dòng phí bán.
 * Luật bắt buộc (Mục 7D): chỉ cộng gộp các tỷ lệ % khi CÙNG CƠ SỞ TÍNH; thiếu số cơ sở thì trả null kèm câu hỏi.
 */
export function evaluateSellingFeeLines(input: {
  listedPrice?: number | null;
  customerPaid?: number | null;
  settlementAmount?: number | null;
  lines: SellingFeeLineInput[];
}): SellingFeeEvaluationResult {
  const groupedPercentByBasis = {
    listed_price: 0,
    customer_paid: 0,
    settlement_amount: 0,
  };
  let fixedTotal = 0;
  const missingBases: SellingFeeBasis[] = [];
  const questions: string[] = [];

  const shopLines = input.lines.filter(
    (line) => (line.payer ?? 'shop') === 'shop' && line.status !== 'unconfirmed'
  );

  for (const line of input.lines) {
    if ((line.payer ?? 'shop') === 'shop' && line.status === 'unconfirmed') {
      questions.push(`Xác nhận mức phí "${line.label}" trước khi đưa vào chi phí bán.`);
    }
  }

  for (const line of shopLines) {
    const shareMultiplier =
      line.orderSharePercent !== null &&
      line.orderSharePercent !== undefined &&
      Number.isFinite(line.orderSharePercent)
        ? Math.min(100, Math.max(0, line.orderSharePercent)) / 100
        : 1;

    if (line.basis === 'fixed_per_order') {
      if (line.fixedAmount !== null && line.fixedAmount !== undefined && Number.isFinite(line.fixedAmount)) {
        fixedTotal += Math.max(0, line.fixedAmount) * shareMultiplier;
      }
      continue;
    }

    if (line.ratePercent !== null && line.ratePercent !== undefined && Number.isFinite(line.ratePercent)) {
      groupedPercentByBasis[line.basis] += Math.max(0, line.ratePercent) * shareMultiplier;
    }
  }

  let total = fixedTotal;

  if (groupedPercentByBasis.listed_price > 0) {
    if (input.listedPrice !== null && input.listedPrice !== undefined && input.listedPrice > 0) {
      total += (input.listedPrice * groupedPercentByBasis.listed_price) / 100;
    } else {
      missingBases.push('listed_price');
      questions.push('Nhập giá niêm yết để tính các khoản phí sàn theo % giá niêm yết.');
    }
  }

  if (groupedPercentByBasis.customer_paid > 0) {
    if (input.customerPaid !== null && input.customerPaid !== undefined && input.customerPaid > 0) {
      total += (input.customerPaid * groupedPercentByBasis.customer_paid) / 100;
    } else {
      missingBases.push('customer_paid');
      questions.push('Nhập số tiền khách thực trả để tính phí thanh toán theo % khách trả.');
    }
  }

  if (groupedPercentByBasis.settlement_amount > 0) {
    if (
      input.settlementAmount !== null &&
      input.settlementAmount !== undefined &&
      input.settlementAmount > 0
    ) {
      total += (input.settlementAmount * groupedPercentByBasis.settlement_amount) / 100;
    } else {
      missingBases.push('settlement_amount');
      questions.push('Nhập tiền sàn quyết toán để tính các khoản phí theo % quyết toán.');
    }
  }

  if (missingBases.length > 0) {
    return {
      totalShopSellingFee: null,
      groupedPercentByBasis,
      missingBases,
      questions,
    };
  }

  return {
    totalShopSellingFee: total,
    groupedPercentByBasis,
    missingBases: [],
    questions,
  };
}

export interface MaxAllowableLandedCostInput {
  sellingPrice: number | null;
  platformFeeAmount?: number | null;
  platformFeePercent?: number | null;
  sellingFeeLines?: SellingFeeLineInput[];
  customerPaid?: number | null;
  settlementAmount?: number | null;
  otherSellingCosts?: number | null;
  targetProfitPerUnit: number | null;
}

export interface MaxAllowableLandedCostOutput {
  maxAllowableLandedCost: number | null;
  breakEvenLandedCost: number | null;
  resolvedPlatformFee: number | null;
  resolvedOtherCosts: number;
  missingComponents: string[];
  questions: string[];
}

/**
 * Công thức mục 8.1: Trần giá vốn về kho cho một đơn = doanh thu ghi nhận cho shop − chi phí bán − lãi mục tiêu.
 * Thiếu giá bán hoặc thiếu phí sàn thì để null kèm câu hỏi (tuyệt đối không tự điền 0).
 */
export function calculateMaxAllowableLandedCost(
  input: MaxAllowableLandedCostInput
): MaxAllowableLandedCostOutput {
  const questions: string[] = [];
  const missingComponents: string[] = [];

  const hasValidSellingPrice =
    input.sellingPrice !== null &&
    input.sellingPrice !== undefined &&
    Number.isFinite(input.sellingPrice) &&
    input.sellingPrice > 0;

  if (!hasValidSellingPrice) {
    questions.push('Hãy nhập giá bán dự kiến cho mỗi sản phẩm.');
  }

  let resolvedPlatformFee: number | null = null;
  if (input.sellingFeeLines && input.sellingFeeLines.length > 0) {
    const lineEval = evaluateSellingFeeLines({
      listedPrice: input.sellingPrice,
      customerPaid: input.customerPaid ?? input.sellingPrice,
      settlementAmount: input.settlementAmount ?? null,
      lines: input.sellingFeeLines,
    });
    resolvedPlatformFee = lineEval.totalShopSellingFee;
    for (const q of lineEval.questions) {
      if (!questions.includes(q)) questions.push(q);
    }
  } else if (
    input.platformFeeAmount !== null &&
    input.platformFeeAmount !== undefined &&
    Number.isFinite(input.platformFeeAmount) &&
    input.platformFeeAmount >= 0
  ) {
    resolvedPlatformFee = input.platformFeeAmount;
  } else if (
    hasValidSellingPrice &&
    input.platformFeePercent !== null &&
    input.platformFeePercent !== undefined &&
    Number.isFinite(input.platformFeePercent) &&
    input.platformFeePercent >= 0
  ) {
    resolvedPlatformFee = (input.sellingPrice! * Math.min(100, input.platformFeePercent)) / 100;
  } else {
    questions.push('Hãy nhập phí sàn / phí bán hàng (nhập 0 nếu bán trực tiếp không tốn phí sàn).');
  }

  let resolvedOtherCosts = 0;
  if (
    input.otherSellingCosts !== null &&
    input.otherSellingCosts !== undefined &&
    Number.isFinite(input.otherSellingCosts) &&
    input.otherSellingCosts >= 0
  ) {
    resolvedOtherCosts = input.otherSellingCosts;
  } else {
    missingComponents.push('chi phí bán khác (quảng cáo, đóng gói)');
  }

  const hasTargetProfit =
    input.targetProfitPerUnit !== null &&
    input.targetProfitPerUnit !== undefined &&
    Number.isFinite(input.targetProfitPerUnit);

  if (!hasTargetProfit) {
    questions.push('Hãy nhập mức lãi mục tiêu mỗi đơn (nhập 0 nếu muốn xem mức hòa vốn).');
  }

  if (!hasValidSellingPrice || resolvedPlatformFee === null) {
    return {
      maxAllowableLandedCost: null,
      breakEvenLandedCost: null,
      resolvedPlatformFee,
      resolvedOtherCosts,
      missingComponents,
      questions,
    };
  }

  const breakEvenLandedCost = input.sellingPrice! - resolvedPlatformFee - resolvedOtherCosts;
  const maxAllowableLandedCost = hasTargetProfit
    ? breakEvenLandedCost - input.targetProfitPerUnit!
    : null;

  return {
    maxAllowableLandedCost,
    breakEvenLandedCost,
    resolvedPlatformFee,
    resolvedOtherCosts,
    missingComponents,
    questions,
  };
}

export interface BasicQuickCalculatorInput {
  unitImportPrice: number | null;
  quantity: number | null;
  shippingFee: number | null;
  sellingPrice: number | null;
  platformFeePercent: number | null;
  platformFeeAmount: number | null;
  otherSellingCostsPerUnit: number | null;
  targetProfitPerUnit: number | null;
  availableCapital: number | null;
  bulkQuantity?: number | null;
  bulkUnitImportPrice?: number | null;
}

export interface BasicQuickCalculatorOutput {
  landedCostPerUnit: number | null;
  totalImportCashNeeded: number | null;
  exceedsAvailableCapital: boolean;
  capitalShortfall: number | null;
  maxAllowableLandedCost: number | null;
  breakEvenLandedCost: number | null;
  estimatedProfitPerUnit: number | null;
  exceedsMaxLandedCost: boolean;
  missingImportComponents: string[];
  followUpQuestions: string[];
  trialVsBulk: {
    trialTotalCapital: number;
    bulkTotalCapital: number;
    extraCapitalForBulk: number;
    unitPriceSavings: number;
  } | null;
}

/**
 * Máy tính nhanh của chế độ Cơ bản (Mục 7G & 1A.4):
 * Mọi ô để trống; tính tức thì khi người dùng nhập; hiện ghi chú các khoản chưa gồm và so sánh nhập thử vs nhập lớn.
 */
export function evaluateBasicQuickCalculator(
  input: BasicQuickCalculatorInput
): BasicQuickCalculatorOutput {
  const quickImport = calculateQuickLandedCost({
    unitPrice: input.unitImportPrice,
    quantity: input.quantity,
    shippingFee: input.shippingFee,
    vatPercent: null,
  });

  const ceiling = calculateMaxAllowableLandedCost({
    sellingPrice: input.sellingPrice,
    platformFeePercent: input.platformFeePercent,
    platformFeeAmount: input.platformFeeAmount,
    otherSellingCosts: input.otherSellingCostsPerUnit,
    targetProfitPerUnit: input.targetProfitPerUnit,
  });

  const landedCostPerUnit = quickImport?.landedCostPerUnit ?? null;
  const totalImportCashNeeded = quickImport?.totalLandedCost ?? null;

  const hasAvailableCapital =
    input.availableCapital !== null &&
    input.availableCapital !== undefined &&
    Number.isFinite(input.availableCapital) &&
    input.availableCapital >= 0;

  const exceedsAvailableCapital =
    hasAvailableCapital &&
    totalImportCashNeeded !== null &&
    totalImportCashNeeded > input.availableCapital!;

  const capitalShortfall =
    exceedsAvailableCapital && totalImportCashNeeded !== null
      ? totalImportCashNeeded - input.availableCapital!
      : null;

  const estimatedProfitPerUnit =
    ceiling.breakEvenLandedCost !== null && landedCostPerUnit !== null
      ? ceiling.breakEvenLandedCost - landedCostPerUnit
      : null;

  const activeCeiling = ceiling.maxAllowableLandedCost ?? ceiling.breakEvenLandedCost;
  const exceedsMaxLandedCost =
    activeCeiling !== null && landedCostPerUnit !== null && landedCostPerUnit > activeCeiling;

  const missingImportComponents: string[] = [];
  if (quickImport) {
    if (input.shippingFee === null) missingImportComponents.push('cước vận chuyển về kho');
    missingImportComponents.push('thuế / phí mua hộ (nếu có)');
  }

  const followUpQuestions: string[] = [];
  for (const q of ceiling.questions) {
    if (followUpQuestions.length < 3) followUpQuestions.push(q);
  }
  if (quickImport && input.shippingFee === null && followUpQuestions.length < 3) {
    followUpQuestions.push('Hỏi xưởng hoặc hãng vận chuyển phí giao hàng trọn gói về tới kho shop.');
  }

  let trialVsBulk: BasicQuickCalculatorOutput['trialVsBulk'] = null;
  if (
    quickImport &&
    input.unitImportPrice !== null &&
    input.bulkQuantity !== null &&
    input.bulkQuantity !== undefined &&
    input.bulkQuantity > 0 &&
    input.bulkUnitImportPrice !== null &&
    input.bulkUnitImportPrice !== undefined &&
    input.bulkUnitImportPrice >= 0
  ) {
    const trialTotalCapital = quickImport.goodsCost;
    const bulkTotalCapital = Math.floor(input.bulkQuantity) * input.bulkUnitImportPrice;
    trialVsBulk = {
      trialTotalCapital,
      bulkTotalCapital,
      extraCapitalForBulk: bulkTotalCapital - trialTotalCapital,
      unitPriceSavings: input.unitImportPrice - input.bulkUnitImportPrice,
    };
  }

  return {
    landedCostPerUnit,
    totalImportCashNeeded,
    exceedsAvailableCapital,
    capitalShortfall,
    maxAllowableLandedCost: ceiling.maxAllowableLandedCost,
    breakEvenLandedCost: ceiling.breakEvenLandedCost,
    estimatedProfitPerUnit,
    exceedsMaxLandedCost,
    missingImportComponents,
    followUpQuestions,
    trialVsBulk,
  };
}

export type CounterpartyRole = 'supplier' | 'carrier' | 'buying_agent';

/**
 * Dựng lời giải thích xác định 2–3 câu trực tiếp từ output của engine (Mục 6.2 [AI 5], Ca 16).
 */
export function buildEngineExplanationText(
  evaluation: QuoteEvaluationResult,
  maxCashToday?: number | null
): string {
  const parts: string[] = [];

  if (evaluation.cashRequiredToday !== null) {
    let cashLine = `Phương án ${evaluation.supplierName} cần chuyển hôm nay ${formatVND(evaluation.cashRequiredToday)}`;
    if (evaluation.capDelta !== null && maxCashToday !== null && maxCashToday !== undefined) {
      if (evaluation.capDelta > 0) {
        cashLine += ` (vượt trần ${formatVND(maxCashToday)} mất ${formatVND(evaluation.capDelta)})`;
      } else {
        cashLine += ` (còn dư ${formatVND(Math.abs(evaluation.capDelta))} so với trần ${formatVND(maxCashToday)})`;
      }
    }
    cashLine += '.';
    parts.push(cashLine);
  } else {
    parts.push(`Phương án ${evaluation.supplierName} chưa xác định đủ số tiền phải chuyển hôm nay do thiếu tỷ lệ đặt cọc.`);
  }

  if (evaluation.totalKnownCost !== null && evaluation.landedCostPerUnit !== null) {
    let costLine = `Tổng chi phí đã biết là ${formatVND(evaluation.totalKnownCost)} (bình quân ${formatVND(evaluation.landedCostPerUnit)} mỗi sản phẩm)`;
    if (evaluation.remainingPayableLater !== null) {
      costLine += `, còn trả sau ${formatVND(evaluation.remainingPayableLater)}`;
    }
    costLine += '.';
    parts.push(costLine);
  }

  if (evaluation.missingItems.length > 0) {
    parts.push(`Trạng thái Chờ xác nhận: còn thiếu ${evaluation.missingItems.join(', ')}.`);
  }

  return parts.join(' ');
}

/**
 * Soạn khung câu hỏi xác định theo từng bên nhận tin (Mục 6.2 [AI 3], Luật E: chỉ tạo nháp để copy, không tự gửi).
 */
export function buildCounterpartyQuestionDraft(params: {
  counterparty: CounterpartyRole;
  counterpartyName: string;
  quantity: number;
  unitLabel: string;
  questions: string[];
}): string {
  const cleanQuestions = params.questions.filter((q) => q.trim() !== '');
  const recipientLabel =
    params.counterparty === 'carrier'
      ? `đơn vị vận chuyển ${params.counterpartyName}`
      : params.counterparty === 'buying_agent'
      ? `bên mua hộ ${params.counterpartyName}`
      : params.counterpartyName;

  if (cleanQuestions.length === 0) {
    return `Chào ${recipientLabel}, bên mình đã kiểm tra đủ thông tin cho lô ${params.quantity} ${params.unitLabel} và sẽ phản hồi xác nhận tiếp theo.`;
  }

  const numbered = cleanQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n');
  if (params.counterparty === 'carrier') {
    return `Chào ${recipientLabel}, bên mình chuẩn bị gửi lô hàng ${params.quantity} ${params.unitLabel}. Nhờ bạn xác nhận giúp bảng cước và cách tính trước khi chốt gửi hàng:\n${numbered}\nCảm ơn bạn hỗ trợ!`;
  }
  if (params.counterparty === 'buying_agent') {
    return `Chào ${recipientLabel}, bên mình cần kiểm tra phương án đặt hàng lô ${params.quantity} ${params.unitLabel}. Nhờ bạn xác nhận rõ phần phí mua hộ, tỷ giá áp dụng và các mốc thu tiền giúp mình:\n${numbered}\nCảm ơn bạn nhiều!`;
  }
  return `Chào ${recipientLabel}, bên mình đang rà soát báo giá cho đơn ${params.quantity} ${params.unitLabel}. Nhờ bạn xác nhận giúp các thông tin còn thiếu trước khi bên mình chuyển cọc:\n${numbered}\nCảm ơn bạn nhiều!`;
}

export interface CounterpartyQuestionTemplate {
  id: string;
  targetParty: CounterpartyRole;
  title: string;
  questions: string[];
  legalDisclaimer: string;
}

const LEGAL_QUESTION_DISCLAIMER =
  'Chỉ gợi ý các câu hỏi xác nhận thông tin thực tế; ứng dụng KHÔNG kết luận thay người dùng về nghĩa vụ thuế, hải quan hoặc hợp quy.';

/**
 * Bộ câu hỏi mẫu gắn chặt theo từng bên nhận tin (Module E):
 * các ô trống không có số mặc định, tuyệt đối không kết luận nghĩa vụ pháp lý.
 */
export function getCounterpartyQuestionTemplates(
  party: CounterpartyRole
): CounterpartyQuestionTemplate[] {
  if (party === 'supplier') {
    return [
      {
        id: 'supplier_textile_conformity',
        targetParty: 'supplier',
        title: 'Hồ sơ hợp quy dệt may & chứng từ nguồn',
        questions: [
          'Mã hàng [nhập mã hàng] bên mình có sẵn chứng từ công bố hợp quy / kết quả kiểm nghiệm theo quy chuẩn hiện hành hay bên nào chịu trách nhiệm cung cấp hồ sơ?',
          'Tem nhãn phụ, thành phần sợi (tỷ lệ chất liệu: __%) và hướng dẫn bảo quản có được gắn sẵn trước khi xuất xưởng không?',
        ],
        legalDisclaimer: LEGAL_QUESTION_DISCLAIMER,
      },
      {
        id: 'supplier_processing_material_origin',
        targetParty: 'supplier',
        title: 'Hàng gia công & nguồn gốc vật liệu',
        questions: [
          'Đơn hàng gia công mã [nhập mã hàng] sử dụng vật liệu từ nguồn nào, có giấy tờ chứng minh xuất xứ nguyên phụ liệu kèm theo khi bàn giao không?',
          'Ai là pháp nhân ký hợp đồng vs tên bên nhận tiền thanh toán ([tên công ty/người nhận]), kế hoạch kiểm hàng tại xưởng thực hiện ở mốc nào?',
        ],
        legalDisclaimer: LEGAL_QUESTION_DISCLAIMER,
      },
    ];
  }

  if (party === 'carrier') {
    return [
      {
        id: 'carrier_high_value_parcel',
        targetParty: 'carrier',
        title: 'Gửi kiện giá trị cao, khai giá & bồi thường',
        questions: [
          'Với kiện hàng giá trị khai báo [tự điền giá trị], bên vận chuyển áp dụng tỷ lệ phí bảo hiểm / khai giá là [__%] hay tính như thế nào?',
          'Nếu thất lạc hoặc hư hỏng trong quá trình vận chuyển, mức bồi thường tối đa là [__ lần cước / % giá trị khai] và cần chứng từ đối chiếu gì khi mở kiện?',
        ],
        legalDisclaimer: LEGAL_QUESTION_DISCLAIMER,
      },
      {
        id: 'carrier_tier_boundary_and_ddp',
        targetParty: 'carrier',
        title: 'Điểm biên bậc cước & phạm vi giao nhận (DDP)',
        questions: [
          'Đúng mốc biên bậc cước [tự điền kg/m³] sẽ tính theo bậc trên hay bậc dưới, lấy cân thực hay cân quy đổi chia hệ số [tự điền hệ số]?',
          'Báo giá trọn gói / DDP đã bao gồm những đầu mục nào tới tận kho [địa điểm nhận] và loại trừ khoản phát sinh nào?',
        ],
        legalDisclaimer: LEGAL_QUESTION_DISCLAIMER,
      },
    ];
  }

  return [
    {
      id: 'agent_market_service_quote',
      targetParty: 'buying_agent',
      title: 'Báo giá dịch vụ mua hộ theo thị trường',
      questions: [
        'Phí dịch vụ mua hộ cho lô [tự điền giá trị/số lượng] là [__%], tỷ giá quy đổi áp dụng theo ngày đặt cọc hay ngày thanh toán phần còn lại?',
        'Dịch vụ có bao gồm kiểm đếm tại kho, chụp ảnh đóng kiện và hỗ trợ khiếu nại đổi trả với xưởng trong vòng [__ ngày] sau khi nhận không?',
      ],
      legalDisclaimer: LEGAL_QUESTION_DISCLAIMER,
    },
  ];
}

// ============================================================================
// GIAI ĐOẠN 2: BA DÒNG THỜI GIAN ĐỘC LẬP, CHỐNG GHI TRÙNG & ĐIỀU CHỈNH TỒN
// ============================================================================

export interface PaymentTimelineInput {
  id: string;
  milestoneLabel: string;
  payeeName?: string | null;
  dueDate?: string | null;
  payableAmount: number;
  paidAmount: number;
  taxAndFeeScope?: 'included' | 'excluded' | 'partial' | 'unknown';
  taxAndFeeIncludedAmount?: number | null;
  status?: 'pending' | 'partial' | 'paid';
}

export interface ShipmentTimelineInput {
  id: string;
  trackingCode?: string | null;
  carrierName?: string | null;
  currentMilestone:
    | 'awaiting_dispatch'
    | 'in_transit'
    | 'arrived_hub'
    | 'carrier_delivered'
    | 'warehouse_received'
    | 'disputed';
  carrierMarkedDelivered?: boolean;
  completedAt?: string | null;
}

export interface ShipmentEventTimelineInput {
  id?: string;
  shipmentId: string;
  eventDedupKey: string;
  eventType:
    | 'dispatch'
    | 'in_transit'
    | 'arrived_hub'
    | 'carrier_delivered'
    | 'warehouse_confirmed'
    | 'adjustment'
    | 'other';
}

export interface ReceiptTimelineInput {
  id: string;
  shipmentId?: string | null;
  eventDedupKey?: string | null;
  expectedQty: number;
  receivedQty: number | null;
  missingQty: number;
  damagedQty: number;
  usableQty: number | null;
  confirmedByUser: boolean;
  confirmedAt?: string | null;
}

export interface CarrierDeliveredWarehouseZeroAlert {
  shipmentId: string;
  trackingCode: string | null;
  carrierName: string | null;
  message: string;
}

export interface PostFinalizeTimelinesSummary {
  paymentSummary: {
    totalPayable: number;
    totalPaid: number;
    remainingPayable: number;
    isFullyPaid: boolean;
    taxAndFeeIncludedTotal: number;
    taxAndFeeScopes: Array<'included' | 'excluded' | 'partial' | 'unknown'>;
  };
  isDelivered: boolean;
  completedAt: string | null;
  sellableInventoryAdded: number | null;
  unconfirmedUsablePendingQty: number;
  totalMissingQty: number;
  totalDamagedQty: number;
  duplicateReceiptKeysDetected: string[];
  carrierDeliveredWarehouseZeroAlerts: CarrierDeliveredWarehouseZeroAlert[];
}

/**
 * Khóa chống ghi trùng thông báo hành trình theo (shipmentId, eventDedupKey) (Ca 8).
 */
export function applyShipmentEventIdempotent(input: {
  existingEvents: ReadonlyArray<ShipmentEventTimelineInput>;
  incomingEvent: ShipmentEventTimelineInput;
}): {
  accepted: boolean;
  duplicateBlocked: boolean;
  reason: string | null;
} {
  const normKey = (input.incomingEvent.eventDedupKey ?? '').trim();
  if (!normKey) {
    return {
      accepted: false,
      duplicateBlocked: false,
      reason: 'Thiếu mã khóa chống trùng sự kiện (event_dedup_key).',
    };
  }

  const alreadyExists = (input.existingEvents ?? []).some(
    (ev) =>
      ev.shipmentId === input.incomingEvent.shipmentId &&
      (ev.eventDedupKey ?? '').trim() === normKey
  );

  if (alreadyExists) {
    return {
      accepted: false,
      duplicateBlocked: true,
      reason: `Sự kiện "${normKey}" đã được ghi nhận trước đó — hệ thống chặn ghi trùng.`,
    };
  }

  return { accepted: true, duplicateBlocked: false, reason: null };
}

/**
 * Kiểm tra điều chỉnh số hàng dùng được sau khi kho đã xác nhận: bắt buộc kèm lý do.
 */
export function prepareConfirmedReceiptAdjustment(input: {
  receiptId: string;
  previousUsableQty: number;
  newUsableQty: number;
  reason: string;
}):
  | {
      ok: true;
      receiptId: string;
      previousUsableQty: number;
      newUsableQty: number;
      deltaQty: number;
      reason: string;
    }
  | { ok: false; error: string } {
  const cleanReason = (input.reason ?? '').trim();
  if (!cleanReason) {
    return {
      ok: false,
      error: 'Kho sửa số dùng được sau khi xác nhận bắt buộc phải ghi rõ lý do điều chỉnh.',
    };
  }
  if (!Number.isInteger(input.newUsableQty) || input.newUsableQty < 0) {
    return {
      ok: false,
      error: 'Số dùng được mới phải là số nguyên không âm.',
    };
  }
  return {
    ok: true,
    receiptId: input.receiptId,
    previousUsableQty: input.previousUsableQty,
    newUsableQty: input.newUsableQty,
    deltaQty: input.newUsableQty - input.previousUsableQty,
    reason: cleanReason,
  };
}

/**
 * Đánh giá độc lập 3 dòng thời gian sau khi chốt (Ca 7 & Ca 8):
 * - Dòng tiền (số dư 0 đ không tự đánh dấu đã giao)
 * - Hành trình kiện (không tự tăng tồn bán được khi hãng báo giao)
 * - Kho nhận (chỉ tăng tồn bán được theo số dùng được đã xác nhận, chống trùng theo eventDedupKey)
 */
export function evaluatePostFinalizeTimelines(input: {
  payments: ReadonlyArray<PaymentTimelineInput>;
  shipments: ReadonlyArray<ShipmentTimelineInput>;
  shipmentEvents: ReadonlyArray<ShipmentEventTimelineInput>;
  receipts: ReadonlyArray<ReceiptTimelineInput>;
}): PostFinalizeTimelinesSummary {
  let totalPayable = 0;
  let totalPaid = 0;
  let taxAndFeeIncludedTotal = 0;
  const scopeSet = new Set<'included' | 'excluded' | 'partial' | 'unknown'>();

  for (const p of input.payments ?? []) {
    totalPayable += Math.max(0, Number(p.payableAmount) || 0);
    totalPaid += Math.max(0, Number(p.paidAmount) || 0);
    const scope = p.taxAndFeeScope ?? 'unknown';
    scopeSet.add(scope);
    if (p.taxAndFeeIncludedAmount !== null && p.taxAndFeeIncludedAmount !== undefined) {
      taxAndFeeIncludedTotal += Math.max(0, Number(p.taxAndFeeIncludedAmount) || 0);
    }
  }

  const remainingPayable = Math.max(0, totalPayable - totalPaid);
  const isFullyPaid = (input.payments?.length ?? 0) > 0 && remainingPayable === 0;

  const seenDedupKeys = new Set<string>();
  const duplicateReceiptKeysDetected: string[] = [];
  let confirmedUsableTotal = 0;
  let confirmedReceiptCount = 0;
  let unconfirmedUsablePendingQty = 0;
  let totalMissingQty = 0;
  let totalDamagedQty = 0;
  let latestConfirmedAt: string | null = null;
  const confirmedReceivedByShipment = new Map<string, number>();

  for (const r of input.receipts ?? []) {
    const dedupKey = (r.eventDedupKey ?? '').trim();
    if (dedupKey) {
      if (seenDedupKeys.has(dedupKey)) {
        duplicateReceiptKeysDetected.push(dedupKey);
        continue;
      }
      seenDedupKeys.add(dedupKey);
    }

    const usable =
      r.usableQty !== null && r.usableQty !== undefined && Number.isFinite(r.usableQty)
        ? Math.max(0, r.usableQty)
        : 0;
    const received =
      r.receivedQty !== null && r.receivedQty !== undefined && Number.isFinite(r.receivedQty)
        ? Math.max(0, r.receivedQty)
        : 0;

    totalMissingQty += Math.max(0, Number(r.missingQty) || 0);
    totalDamagedQty += Math.max(0, Number(r.damagedQty) || 0);

    if (r.confirmedByUser) {
      confirmedReceiptCount += 1;
      confirmedUsableTotal += usable;
      if (r.shipmentId) {
        confirmedReceivedByShipment.set(
          r.shipmentId,
          (confirmedReceivedByShipment.get(r.shipmentId) ?? 0) + received
        );
      }
      if (r.confirmedAt && (!latestConfirmedAt || r.confirmedAt > latestConfirmedAt)) {
        latestConfirmedAt = r.confirmedAt;
      }
    } else {
      unconfirmedUsablePendingQty += usable;
    }
  }

  const carrierDeliveredWarehouseZeroAlerts: CarrierDeliveredWarehouseZeroAlert[] = [];
  for (const s of input.shipments ?? []) {
    const carrierSaysDelivered =
      Boolean(s.carrierMarkedDelivered) ||
      s.currentMilestone === 'carrier_delivered' ||
      (input.shipmentEvents ?? []).some(
        (e) => e.shipmentId === s.id && e.eventType === 'carrier_delivered'
      );

    if (carrierSaysDelivered) {
      const receivedForShipment = confirmedReceivedByShipment.get(s.id) ?? 0;
      if (receivedForShipment === 0) {
        carrierDeliveredWarehouseZeroAlerts.push({
          shipmentId: s.id,
          trackingCode: s.trackingCode ?? null,
          carrierName: s.carrierName ?? null,
          message: `Hãng vận chuyển${
            s.carrierName ? ` (${s.carrierName})` : ''
          } đã báo giao kiện ${s.trackingCode ?? s.id}, nhưng kho xác nhận nhận 0 — cần mở đối chiếu ngay.`,
        });
      }
    }
  }

  const isDelivered =
    confirmedReceiptCount > 0 &&
    carrierDeliveredWarehouseZeroAlerts.length === 0 &&
    confirmedUsableTotal + totalMissingQty + totalDamagedQty > 0;

  return {
    paymentSummary: {
      totalPayable,
      totalPaid,
      remainingPayable,
      isFullyPaid,
      taxAndFeeIncludedTotal,
      taxAndFeeScopes: [...scopeSet],
    },
    isDelivered,
    completedAt: isDelivered ? latestConfirmedAt : null,
    sellableInventoryAdded: confirmedReceiptCount > 0 ? confirmedUsableTotal : null,
    unconfirmedUsablePendingQty,
    totalMissingQty,
    totalDamagedQty,
    duplicateReceiptKeysDetected,
    carrierDeliveredWarehouseZeroAlerts,
  };
}

export interface CarrierDeliveredDiscrepancy {
  shipmentId: string;
  trackingCode: string | null;
  carrierName: string | null;
  message: string;
  defaultIncidentDraft: {
    sourceKind: 'shipment';
    shipmentId: string;
    trackingCode: string | null;
    title: string;
  };
}

/**
 * Phát hiện mọi kiện hàng có dấu hiệu "Hãng đã báo giao nhưng kho xác nhận nhận 0" (Ca 8),
 * trả thông tin đối chiếu gắn mã vận đơn và mã shipment để mở xử lý ngay.
 */
export function detectCarrierDeliveredWarehouseZeroDiscrepancies(input: {
  shipments: ReadonlyArray<ShipmentTimelineInput>;
  shipmentEvents: ReadonlyArray<ShipmentEventTimelineInput>;
  receipts: ReadonlyArray<ReceiptTimelineInput>;
}): CarrierDeliveredDiscrepancy[] {
  const confirmedReceivedByShipment = new Map<string, number>();

  for (const r of input.receipts ?? []) {
    if (!r.shipmentId || !r.confirmedByUser) continue;
    const recv = r.receivedQty ?? 0;
    confirmedReceivedByShipment.set(
      r.shipmentId,
      (confirmedReceivedByShipment.get(r.shipmentId) ?? 0) + Math.max(0, recv)
    );
  }

  const results: CarrierDeliveredDiscrepancy[] = [];
  for (const s of input.shipments ?? []) {
    const carrierDelivered =
      Boolean(s.carrierMarkedDelivered) ||
      s.currentMilestone === 'carrier_delivered' ||
      (input.shipmentEvents ?? []).some(
        (ev) => ev.shipmentId === s.id && ev.eventType === 'carrier_delivered'
      );

    if (!carrierDelivered) continue;
    const received = confirmedReceivedByShipment.get(s.id) ?? 0;
    if (received === 0) {
      const codeLabel = s.trackingCode ?? s.id;
      results.push({
        shipmentId: s.id,
        trackingCode: s.trackingCode ?? null,
        carrierName: s.carrierName ?? null,
        message: `Hãng đã báo giao kiện ${codeLabel}${
          s.carrierName ? ` (${s.carrierName})` : ''
        } nhưng kho nhận 0 — cần mở đối chiếu ngay.`,
        defaultIncidentDraft: {
          sourceKind: 'shipment',
          shipmentId: s.id,
          trackingCode: s.trackingCode ?? null,
          title: `Đối chiếu vận đơn ${codeLabel}: hãng báo giao nhưng kho nhận 0`,
        },
      });
    }
  }

  return results;
}

export interface IncidentSummaryInput {
  id: string;
  sourceKind: 'shipment' | 'return_order' | 'warehouse_shortage';
  status: 'open' | 'negotiating' | 'resolved' | 'closed';
  missingOrDamagedQty: number | null;
  actualExtraCost: number | null;
  carrierOfferedAmount: number | null;
  shopAcceptedAmount: number | null;
  receivedCompensationAmount: number | null;
  payoutProofRef: string | null;
}

export interface IncidentSummaryOutput {
  totalCount: number;
  openCount: number;
  resolvedOrClosedCount: number;
  totalMissingOrDamagedQty: number;
  totalActualExtraCost: number;
  totalCarrierOfferedCompensation: number;
  totalShopAcceptedCompensation: number;
  totalReceivedCompensation: number;
  pendingPayoutProofIds: string[];
  warnings: string[];
}

/**
 * Tổng hợp sổ sự cố và bồi thường theo 3 cột tách biệt (Ca 11):
 * - Đề nghị (carrier_offered_amount)
 * - Shop chấp nhận (shop_accepted_amount)
 * - Đã nhận thực tế (received_compensation_amount): CHỈ cộng khi > 0 và có chứng cứ chi trả (payoutProofRef).
 */
export function evaluateIncidentsSummary(
  incidents: ReadonlyArray<IncidentSummaryInput>
): IncidentSummaryOutput {
  let openCount = 0;
  let resolvedOrClosedCount = 0;
  let totalMissingOrDamagedQty = 0;
  let totalActualExtraCost = 0;
  let totalCarrierOfferedCompensation = 0;
  let totalShopAcceptedCompensation = 0;
  let totalReceivedCompensation = 0;
  const pendingPayoutProofIds: string[] = [];
  const warnings: string[] = [];

  for (const inc of incidents ?? []) {
    if (inc.status === 'resolved' || inc.status === 'closed') {
      resolvedOrClosedCount += 1;
    } else {
      openCount += 1;
    }

    if (inc.missingOrDamagedQty !== null && Number.isFinite(inc.missingOrDamagedQty) && inc.missingOrDamagedQty > 0) {
      totalMissingOrDamagedQty += inc.missingOrDamagedQty;
    }
    if (inc.actualExtraCost !== null && Number.isFinite(inc.actualExtraCost) && inc.actualExtraCost > 0) {
      totalActualExtraCost += inc.actualExtraCost;
    }
    if (
      inc.carrierOfferedAmount !== null &&
      Number.isFinite(inc.carrierOfferedAmount) &&
      inc.carrierOfferedAmount > 0
    ) {
      totalCarrierOfferedCompensation += inc.carrierOfferedAmount;
    }
    if (
      inc.shopAcceptedAmount !== null &&
      Number.isFinite(inc.shopAcceptedAmount) &&
      inc.shopAcceptedAmount > 0
    ) {
      totalShopAcceptedCompensation += inc.shopAcceptedAmount;
    }

    if (
      inc.receivedCompensationAmount !== null &&
      Number.isFinite(inc.receivedCompensationAmount) &&
      inc.receivedCompensationAmount > 0
    ) {
      const hasProof = Boolean(inc.payoutProofRef && inc.payoutProofRef.trim().length > 0);
      if (hasProof) {
        totalReceivedCompensation += inc.receivedCompensationAmount;
      } else {
        pendingPayoutProofIds.push(inc.id);
        warnings.push(
          `Sự cố ${inc.id} có số tiền đã nhận nhưng chưa gắn chứng cứ chi trả (payout_proof_ref), nên chưa cộng vào tổng tiền đã nhận.`
        );
      }
    }
  }

  return {
    totalCount: (incidents ?? []).length,
    openCount,
    resolvedOrClosedCount,
    totalMissingOrDamagedQty,
    totalActualExtraCost,
    totalCarrierOfferedCompensation,
    totalShopAcceptedCompensation,
    totalReceivedCompensation,
    pendingPayoutProofIds,
    warnings,
  };
}

/**
 * Đóng băng điều khoản đã chốt từ plan_versions mới nhất và các commitments ĐÃ được người dùng xác nhận
 * để gắn trực tiếp vào hồ sơ sự cố.
 */
export function buildIncidentCommittedTermsSnapshot(input: {
  planVersion: {
    id: string;
    versionNumber: number;
    selectedSupplierName: string | null;
    lockedTotalKnown: number | null;
    lockedDepositAmount: number | null;
    lockedUnitCostMin: number | null;
    lockedUnitCostMax: number | null;
    committedAt: string;
  } | null;
  commitments: ReadonlyArray<{
    id: string;
    clauseText: string;
    counterpartyType: string;
    counterpartyName: string | null;
    status: string;
    confirmedByUser: boolean;
    sourceRef: string | null;
  }>;
}): Array<Record<string, unknown>> {
  const snapshot: Array<Record<string, unknown>> = [];

  if (input.planVersion) {
    snapshot.push({
      kind: 'plan_version',
      plan_version_id: input.planVersion.id,
      version_number: input.planVersion.versionNumber,
      selected_supplier_name: input.planVersion.selectedSupplierName,
      locked_total_known: input.planVersion.lockedTotalKnown,
      locked_deposit_amount: input.planVersion.lockedDepositAmount,
      locked_unit_cost_min: input.planVersion.lockedUnitCostMin,
      locked_unit_cost_max: input.planVersion.lockedUnitCostMax,
      committed_at: input.planVersion.committedAt,
    });
  }

  for (const c of input.commitments ?? []) {
    if (!c.confirmedByUser) continue;
    snapshot.push({
      kind: 'commitment',
      commitment_id: c.id,
      counterparty_type: c.counterpartyType,
      counterparty_name: c.counterpartyName,
      clause_text: c.clauseText,
      source_ref: c.sourceRef,
      status: c.status,
    });
  }

  return snapshot;
}

export interface SalesSettlementInput {
  id: string;
  orderRef: string;
  soldQty?: number | null;
  customerPaidAmount: number | null;
  platformSubsidyAmount: number | null;
  settlementAmount: number | null;
  commissionSettingPercent: number | null;
  commissionDisplayedPercent: number | null;
  commissionActualAmount: number | null;
  adsCostAmount: number | null;
  externalAdsCostAmount: number | null;
  refundAmount: number | null;
  packagingCostAmount: number | null;
  otherSellingCostAmount: number | null;
}

export interface EvaluatedSalesSettlementRow extends SalesSettlementInput {
  displayStatus: 'Chờ quyết toán' | 'Đã quyết toán' | 'Hoàn hàng';
  canInferProfit: boolean;
  impliedGrossBeforeSingleDeductions: number | null;
  totalSingleCountedPlatformDeductions: number;
}

export interface SalesSettlementSummary {
  rows: EvaluatedSalesSettlementRow[];
  totalCount: number;
  pendingSettlementCount: number;
  settledCount: number;
  refundedCount: number;
  totalCustomerPaid: number;
  totalPlatformSubsidy: number;
  totalSettledAmount: number;
  totalCommissionActual: number;
  totalPlatformAds: number;
  totalSingleCountedPlatformDeductions: number;
  totalExternalAdsCost: number;
  totalPackagingCost: number;
  totalOtherSellingCost: number;
  totalRefundAmount: number;
}

/**
 * Đánh giá bảng quyết toán phía bán (`sales_settlements`):
 * - Ca 9: Chưa có `settlementAmount` thì giữ trạng thái `'Chờ quyết toán'` và `canInferProfit = false`.
 * - Ca 10: Hoa hồng cài, hoa hồng hiển thị, hoa hồng thực trừ nằm ở 3 trường tách biệt;
 *   hoa hồng thực trừ và quảng cáo trên cùng một đơn mỗi khoản chỉ được trừ đúng 1 lần.
 */
export function evaluateSalesSettlements(
  inputs: ReadonlyArray<SalesSettlementInput>
): SalesSettlementSummary {
  let pendingSettlementCount = 0;
  let settledCount = 0;
  let refundedCount = 0;
  let totalCustomerPaid = 0;
  let totalPlatformSubsidy = 0;
  let totalSettledAmount = 0;
  let totalCommissionActual = 0;
  let totalPlatformAds = 0;
  let totalExternalAdsCost = 0;
  let totalPackagingCost = 0;
  let totalOtherSellingCost = 0;
  let totalRefundAmount = 0;

  const nonNegOrNull = (n: number | null | undefined): number | null =>
    n !== null && n !== undefined && Number.isFinite(n) && n >= 0 ? n : null;

  const rows: EvaluatedSalesSettlementRow[] = (inputs ?? []).map((item) => {
    const customerPaid = nonNegOrNull(item.customerPaidAmount);
    const subsidy = nonNegOrNull(item.platformSubsidyAmount);
    const settlement = nonNegOrNull(item.settlementAmount);
    const commissionActual = nonNegOrNull(item.commissionActualAmount);
    const adsCost = nonNegOrNull(item.adsCostAmount);
    const externalAds = nonNegOrNull(item.externalAdsCostAmount);
    const refund = nonNegOrNull(item.refundAmount);
    const packaging = nonNegOrNull(item.packagingCostAmount);
    const otherCost = nonNegOrNull(item.otherSellingCostAmount);

    if (customerPaid !== null) totalCustomerPaid += customerPaid;
    if (subsidy !== null) totalPlatformSubsidy += subsidy;
    if (externalAds !== null) totalExternalAdsCost += externalAds;
    if (packaging !== null) totalPackagingCost += packaging;
    if (otherCost !== null) totalOtherSellingCost += otherCost;
    if (refund !== null) totalRefundAmount += refund;

    const singleDeductions = (commissionActual ?? 0) + (adsCost ?? 0);
    if (commissionActual !== null) totalCommissionActual += commissionActual;
    if (adsCost !== null) totalPlatformAds += adsCost;

    const impliedGrossBeforeSingleDeductions =
      customerPaid !== null || subsidy !== null
        ? (customerPaid ?? 0) + (subsidy ?? 0)
        : null;

    let displayStatus: EvaluatedSalesSettlementRow['displayStatus'] = 'Chờ quyết toán';
    let canInferProfit = false;

    if (refund !== null && refund > 0 && settlement === null) {
      displayStatus = 'Hoàn hàng';
      refundedCount += 1;
    } else if (settlement === null) {
      displayStatus = 'Chờ quyết toán';
      pendingSettlementCount += 1;
    } else {
      displayStatus = 'Đã quyết toán';
      settledCount += 1;
      totalSettledAmount += settlement;
      canInferProfit = true;
    }

    return {
      ...item,
      displayStatus,
      canInferProfit,
      impliedGrossBeforeSingleDeductions,
      totalSingleCountedPlatformDeductions: singleDeductions,
    };
  });

  return {
    rows,
    totalCount: rows.length,
    pendingSettlementCount,
    settledCount,
    refundedCount,
    totalCustomerPaid,
    totalPlatformSubsidy,
    totalSettledAmount,
    totalCommissionActual,
    totalPlatformAds,
    totalSingleCountedPlatformDeductions: totalCommissionActual + totalPlatformAds,
    totalExternalAdsCost,
    totalPackagingCost,
    totalOtherSellingCost,
    totalRefundAmount,
  };
}

export interface ContributionMarginInput {
  settlementAmount: number | null;
  cogs: number | null;
  externalAdsCost?: number | null;
  packagingCost?: number | null;
  otherSellingCost?: number | null;
}

export interface ContributionMarginResult {
  contributionMargin: number | null;
  statusLabel: 'Đã tính lãi đóng góp' | 'Chờ quyết toán' | 'Thiếu giá vốn hàng đã bán';
  missingFields: string[];
  unenteredOptionalFields: string[];
}

/**
 * Mục 8.1 & 2.6: Lãi đóng góp = tiền sàn quyết toán - giá vốn hàng đã bán - quảng cáo ngoài sàn - bao bì - chi phí khác.
 */
export function calculateContributionMargin(
  input: ContributionMarginInput
): ContributionMarginResult {
  const missingFields: string[] = [];
  const unenteredOptionalFields: string[] = [];

  if (
    input.externalAdsCost === null ||
    input.externalAdsCost === undefined ||
    !Number.isFinite(input.externalAdsCost)
  ) {
    unenteredOptionalFields.push('Quảng cáo ngoài sàn');
  }
  if (
    input.packagingCost === null ||
    input.packagingCost === undefined ||
    !Number.isFinite(input.packagingCost)
  ) {
    unenteredOptionalFields.push('Bao bì đóng gói');
  }
  if (
    input.otherSellingCost === null ||
    input.otherSellingCost === undefined ||
    !Number.isFinite(input.otherSellingCost)
  ) {
    unenteredOptionalFields.push('Chi phí khác');
  }

  if (
    input.settlementAmount === null ||
    !Number.isFinite(input.settlementAmount) ||
    input.settlementAmount < 0
  ) {
    missingFields.push('Tiền quyết toán');
  }
  if (input.cogs === null || !Number.isFinite(input.cogs) || input.cogs < 0) {
    missingFields.push('Giá vốn hàng đã bán');
  }

  if (missingFields.length > 0) {
    return {
      contributionMargin: null,
      statusLabel: missingFields.includes('Tiền quyết toán')
        ? 'Chờ quyết toán'
        : 'Thiếu giá vốn hàng đã bán',
      missingFields,
      unenteredOptionalFields,
    };
  }

  const raw =
    input.settlementAmount! -
    input.cogs! -
    (input.externalAdsCost ?? 0) -
    (input.packagingCost ?? 0) -
    (input.otherSellingCost ?? 0);

  return {
    contributionMargin: Math.round(raw * 100) / 100,
    statusLabel: 'Đã tính lãi đóng góp',
    missingFields: [],
    unenteredOptionalFields,
  };
}

export interface ExpectedReturnAdjustedProfitInput {
  contributionMargin: number | null;
  returnRatePercent: number | null;
  returnCostPerOrder: number | null;
  resellableRatePercent: number | null;
  unitCost: number | null;
}

export interface ExpectedReturnAdjustedProfitResult {
  expectedProfit: number | null;
  missingFields: string[];
  question: string | null;
}

/**
 * Mục 8.1 & 2.6:
 * Lãi kỳ vọng = (1 - r) * lãi đóng góp - r * (chi phí hoàn + (1 - tỷ lệ bán lại được) * giá vốn).
 * Tất cả tham số hoàn hàng phải do shop nhập; thiếu tham số thì trả null kèm câu hỏi.
 */
export function calculateExpectedReturnAdjustedProfit(
  input: ExpectedReturnAdjustedProfitInput
): ExpectedReturnAdjustedProfitResult {
  const missingFields: string[] = [];
  if (input.contributionMargin === null || !Number.isFinite(input.contributionMargin)) {
    missingFields.push('Lãi đóng góp trước hoàn');
  }
  if (
    input.returnRatePercent === null ||
    !Number.isFinite(input.returnRatePercent) ||
    input.returnRatePercent < 0 ||
    input.returnRatePercent > 100
  ) {
    missingFields.push('Tỷ lệ hoàn (%)');
  }
  if (
    input.returnCostPerOrder === null ||
    !Number.isFinite(input.returnCostPerOrder) ||
    input.returnCostPerOrder < 0
  ) {
    missingFields.push('Chi phí một đơn hoàn');
  }
  if (
    input.resellableRatePercent === null ||
    !Number.isFinite(input.resellableRatePercent) ||
    input.resellableRatePercent < 0 ||
    input.resellableRatePercent > 100
  ) {
    missingFields.push('Tỷ lệ hàng hoàn bán lại được (%)');
  }
  if (input.unitCost === null || !Number.isFinite(input.unitCost) || input.unitCost < 0) {
    missingFields.push('Giá vốn đơn vị');
  }

  if (missingFields.length > 0) {
    return {
      expectedProfit: null,
      missingFields,
      question: `Cần bạn nhập ${missingFields.join(', ')} để tính lãi kỳ vọng sau hoàn (hệ thống không đặt tỷ lệ hoàn mặc định).`,
    };
  }

  const r = input.returnRatePercent! / 100;
  const resellableRatio = input.resellableRatePercent! / 100;
  const raw =
    (1 - r) * input.contributionMargin! -
    r * (input.returnCostPerOrder! + (1 - resellableRatio) * input.unitCost!);

  return {
    expectedProfit: Math.round(raw * 100) / 100,
    missingFields: [],
    question: null,
  };
}

export interface ActualUnitCostVarianceInput {
  confirmedPaidTotal: number;
  remainingUnpaidTotal: number;
  incidentExtraCostTotal: number;
  verifiedReceivedCompensationTotal: number;
  allocatedConsolidatedFreightTotal: number;
  sellableUnitsFromConfirmedReceipts: number | null;
  budgetedTotalKnown: number | null;
  budgetedUnitCostMin: number | null;
  budgetedUnitCostMax: number | null;
}

export interface ActualUnitCostVarianceResult {
  confirmedActualTotalCost: number;
  estimatedRemainingTotalCost: number;
  sellableUnits: number | null;
  actualConfirmedUnitCost: number | null;
  actualProjectedUnitCost: number | null;
  budgetedTotalKnown: number | null;
  budgetedUnitCostMin: number | null;
  budgetedUnitCostMax: number | null;
  unitCostVarianceFromMinBudget: number | null;
  unitCostVarianceFromMaxBudget: number | null;
  totalCostVarianceFromBudget: number | null;
  varianceStatus: 'under_budget' | 'within_budget_range' | 'over_budget' | 'no_budget_baseline';
  question: string | null;
}

/**
 * Mục 8.1 & 2.6:
 * Giá vốn thực tế mỗi sản phẩm = tổng chi phí thực / số bán được (từ phiếu kho đã xác nhận, đã trừ thiếu & lỗi).
 * Hiển thị tách bạch 2 phần: đã xác nhận và ước tính/còn phải trả, đồng thời so sánh với dự toán plan_versions.
 */
export function calculateActualUnitCostAndVariance(
  input: ActualUnitCostVarianceInput
): ActualUnitCostVarianceResult {
  const confirmedActualTotalCost = Math.max(
    0,
    Math.round(
      (input.confirmedPaidTotal +
        input.incidentExtraCostTotal +
        input.allocatedConsolidatedFreightTotal -
        input.verifiedReceivedCompensationTotal) *
        100
    ) / 100
  );
  const estimatedRemainingTotalCost = Math.max(
    0,
    Math.round(input.remainingUnpaidTotal * 100) / 100
  );

  const sellable =
    input.sellableUnitsFromConfirmedReceipts !== null &&
    Number.isFinite(input.sellableUnitsFromConfirmedReceipts) &&
    input.sellableUnitsFromConfirmedReceipts > 0
      ? input.sellableUnitsFromConfirmedReceipts
      : null;

  const totalCostVarianceFromBudget =
    input.budgetedTotalKnown !== null && Number.isFinite(input.budgetedTotalKnown)
      ? Math.round((confirmedActualTotalCost - input.budgetedTotalKnown) * 100) / 100
      : null;

  if (sellable === null) {
    return {
      confirmedActualTotalCost,
      estimatedRemainingTotalCost,
      sellableUnits: null,
      actualConfirmedUnitCost: null,
      actualProjectedUnitCost: null,
      budgetedTotalKnown: input.budgetedTotalKnown,
      budgetedUnitCostMin: input.budgetedUnitCostMin,
      budgetedUnitCostMax: input.budgetedUnitCostMax,
      unitCostVarianceFromMinBudget: null,
      unitCostVarianceFromMaxBudget: null,
      totalCostVarianceFromBudget,
      varianceStatus: 'no_budget_baseline',
      question:
        'Chưa có số lượng hàng dùng được đã xác nhận từ phiếu kho nên chưa chia được giá vốn thực tế mỗi sản phẩm.',
    };
  }

  const actualConfirmedUnitCost = Math.round((confirmedActualTotalCost / sellable) * 100) / 100;
  const actualProjectedUnitCost =
    Math.round(((confirmedActualTotalCost + estimatedRemainingTotalCost) / sellable) * 100) / 100;

  const unitCostVarianceFromMinBudget =
    input.budgetedUnitCostMin !== null && Number.isFinite(input.budgetedUnitCostMin)
      ? Math.round((actualConfirmedUnitCost - input.budgetedUnitCostMin) * 100) / 100
      : null;
  const unitCostVarianceFromMaxBudget =
    input.budgetedUnitCostMax !== null && Number.isFinite(input.budgetedUnitCostMax)
      ? Math.round((actualConfirmedUnitCost - input.budgetedUnitCostMax) * 100) / 100
      : null;

  let varianceStatus: ActualUnitCostVarianceResult['varianceStatus'] = 'no_budget_baseline';
  if (input.budgetedUnitCostMax !== null || input.budgetedUnitCostMin !== null) {
    if (input.budgetedUnitCostMax !== null && actualConfirmedUnitCost > input.budgetedUnitCostMax) {
      varianceStatus = 'over_budget';
    } else if (
      input.budgetedUnitCostMin !== null &&
      actualConfirmedUnitCost < input.budgetedUnitCostMin
    ) {
      varianceStatus = 'under_budget';
    } else {
      varianceStatus = 'within_budget_range';
    }
  }

  return {
    confirmedActualTotalCost,
    estimatedRemainingTotalCost,
    sellableUnits: sellable,
    actualConfirmedUnitCost,
    actualProjectedUnitCost,
    budgetedTotalKnown: input.budgetedTotalKnown,
    budgetedUnitCostMin: input.budgetedUnitCostMin,
    budgetedUnitCostMax: input.budgetedUnitCostMax,
    unitCostVarianceFromMinBudget,
    unitCostVarianceFromMaxBudget,
    totalCostVarianceFromBudget,
    varianceStatus,
    question: null,
  };
}

export interface EffectiveSettlementFeeRatesInput {
  customerPaidAmount: number | null;
  platformSubsidyAmount: number | null;
  settlementAmount: number | null;
  commissionSettingPercent: number | null;
  commissionDisplayedPercent: number | null;
  commissionActualAmount: number | null;
  adsCostAmount: number | null;
  otherPlatformFeesAmount?: number | null;
}

export interface EffectiveSettlementFeeRatesResult {
  grossOrderBase: number | null;
  effectiveCommissionRateOnGrossPercent: number | null;
  effectiveTotalDeductionRateOnGrossPercent: number | null;
  commissionGapFromSettingPercent: number | null;
  question: string | null;
}

/**
 * Mục 2.7: Tính phí hiệu dụng thực tế từ số liệu một đơn đã quyết toán để gợi ý cập nhật bộ phí bán
 * (chỉ mang tính tham khảo/gợi ý, tuyệt đối không tự ghi đè bộ phí của đợt).
 */
export function calculateEffectiveSettlementFeeRates(
  input: EffectiveSettlementFeeRatesInput
): EffectiveSettlementFeeRatesResult {
  const gross =
    input.customerPaidAmount !== null || input.platformSubsidyAmount !== null
      ? (input.customerPaidAmount ?? 0) + (input.platformSubsidyAmount ?? 0)
      : null;

  if (gross === null || !Number.isFinite(gross) || gross <= 0) {
    return {
      grossOrderBase: null,
      effectiveCommissionRateOnGrossPercent: null,
      effectiveTotalDeductionRateOnGrossPercent: null,
      commissionGapFromSettingPercent: null,
      question:
        'Thiếu giá khách trả hoặc tiền trợ giá làm cơ sở chia để tính tỷ lệ phí hiệu dụng (%) trên đơn.',
    };
  }

  const effectiveCommissionRateOnGrossPercent =
    input.commissionActualAmount !== null &&
    Number.isFinite(input.commissionActualAmount) &&
    input.commissionActualAmount >= 0
      ? Math.round(((input.commissionActualAmount / gross) * 100) * 100) / 100
      : null;

  const totalDeduction =
    (input.commissionActualAmount ?? 0) +
    (input.adsCostAmount ?? 0) +
    (input.otherPlatformFeesAmount ?? 0);

  const effectiveTotalDeductionRateOnGrossPercent =
    input.commissionActualAmount !== null ||
    input.adsCostAmount !== null ||
    (input.otherPlatformFeesAmount ?? null) !== null
      ? Math.round(((totalDeduction / gross) * 100) * 100) / 100
      : null;

  const commissionGapFromSettingPercent =
    effectiveCommissionRateOnGrossPercent !== null &&
    input.commissionSettingPercent !== null &&
    Number.isFinite(input.commissionSettingPercent)
      ? Math.round(
          (effectiveCommissionRateOnGrossPercent - input.commissionSettingPercent) * 100
        ) / 100
      : null;

  return {
    grossOrderBase: gross,
    effectiveCommissionRateOnGrossPercent,
    effectiveTotalDeductionRateOnGrossPercent,
    commissionGapFromSettingPercent,
    question: null,
  };
}

export type ConsolidatedAllocationMethod = 'by_weight' | 'by_value' | 'by_package';

export interface ConsolidatedFreightItemInput {
  itemId: string;
  label: string;
  weightKg: number | null;
  goodsValue: number | null;
  packageCount: number | null;
}

export interface ConsolidatedFreightAllocationRow {
  itemId: string;
  label: string;
  metricValue: number;
  shareRatio: number;
  allocatedFreightAmount: number;
}

export interface ConsolidatedFreightAllocationResult {
  ok: boolean;
  allocationMethod: ConsolidatedAllocationMethod | null;
  totalSharedFreightAmount: number | null;
  totalMetricValue: number;
  allocations: ConsolidatedFreightAllocationRow[];
  missingItemIds: string[];
  question: string | null;
}

/**
 * Mục 2.9: Phân bổ cước chung cho chuyến hàng gom nhiều xưởng.
 * Luật bắt buộc:
 * - Phương thức phân bổ do người dùng tự chọn (`by_weight`, `by_value`, `by_package`), KHÔNG đặt mặc định.
 * - Thiếu phương thức, thiếu tổng cước, hoặc bất kỳ thành viên nào thiếu/bằng 0 số đo tương ứng -> trả ok=false kèm câu hỏi rõ.
 * - Khi đủ dữ liệu: chia đúng tỷ lệ theo phương pháp Hamilton (largest-remainder) để tổng khớp chính xác tuyệt đối.
 */
export function allocateConsolidatedFreight(input: {
  totalSharedFreightAmount: number | null;
  allocationMethod: ConsolidatedAllocationMethod | null;
  items: ReadonlyArray<ConsolidatedFreightItemInput>;
}): ConsolidatedFreightAllocationResult {
  const { totalSharedFreightAmount, allocationMethod, items } = input;

  if (!allocationMethod) {
    return {
      ok: false,
      allocationMethod: null,
      totalSharedFreightAmount,
      totalMetricValue: 0,
      allocations: [],
      missingItemIds: [],
      question:
        'Bạn chưa chọn cách phân bổ cước chung (theo cân nặng, theo giá trị hàng, hay theo số kiện). Vui lòng tự chọn vì hệ thống không đặt mặc định.',
    };
  }

  if (
    totalSharedFreightAmount === null ||
    !Number.isFinite(totalSharedFreightAmount) ||
    totalSharedFreightAmount < 0
  ) {
    return {
      ok: false,
      allocationMethod,
      totalSharedFreightAmount: null,
      totalMetricValue: 0,
      allocations: [],
      missingItemIds: [],
      question: 'Cần nhập tổng cước chung hợp lệ trước khi phân bổ cho từng xưởng/đợt.',
    };
  }

  if (!items || items.length === 0) {
    return {
      ok: false,
      allocationMethod,
      totalSharedFreightAmount,
      totalMetricValue: 0,
      allocations: [],
      missingItemIds: [],
      question: 'Chưa có xưởng hoặc đợt thành viên nào trong chuyến hàng gom.',
    };
  }

  const getMetric = (item: ConsolidatedFreightItemInput): number | null => {
    const val =
      allocationMethod === 'by_weight'
        ? item.weightKg
        : allocationMethod === 'by_value'
          ? item.goodsValue
          : item.packageCount;
    return val !== null && Number.isFinite(val) && val > 0 ? val : null;
  };

  const missingItemIds: string[] = [];
  const extractedMetrics: number[] = [];

  for (const item of items) {
    const m = getMetric(item);
    if (m === null) {
      missingItemIds.push(item.itemId);
      extractedMetrics.push(0);
    } else {
      extractedMetrics.push(m);
    }
  }

  if (missingItemIds.length > 0) {
    const metricLabel =
      allocationMethod === 'by_weight'
        ? 'cân nặng (kg)'
        : allocationMethod === 'by_value'
          ? 'giá trị hàng'
          : 'số kiện';
    return {
      ok: false,
      allocationMethod,
      totalSharedFreightAmount,
      totalMetricValue: 0,
      allocations: [],
      missingItemIds,
      question: `Một số xưởng thành viên chưa có ${metricLabel} hợp lệ (> 0). Hệ thống không tự chia đều — vui lòng bổ sung trước khi phân bổ.`,
    };
  }

  const totalMetricValue = extractedMetrics.reduce((s, v) => s + v, 0);
  const scale = Number.isInteger(totalSharedFreightAmount) ? 1 : 100;
  const scaledTotal = Math.round(totalSharedFreightAmount * scale);

  const exactShares = items.map((item, idx) => {
    const ratio = extractedMetrics[idx] / totalMetricValue;
    const exactScaled = ratio * scaledTotal;
    const floored = Math.floor(exactScaled);
    return {
      idx,
      item,
      metricValue: extractedMetrics[idx],
      ratio,
      floored,
      remainder: exactScaled - floored,
    };
  });

  let remainingUnits = scaledTotal - exactShares.reduce((s, x) => s + x.floored, 0);
  const sortedByRemainder = [...exactShares].sort((a, b) => b.remainder - a.remainder);
  const bonusUnits = new Array<number>(items.length).fill(0);
  let cursor = 0;
  while (remainingUnits > 0 && sortedByRemainder.length > 0) {
    bonusUnits[sortedByRemainder[cursor % sortedByRemainder.length].idx] += 1;
    remainingUnits -= 1;
    cursor += 1;
  }

  const allocations: ConsolidatedFreightAllocationRow[] = exactShares.map((entry, idx) => ({
    itemId: entry.item.itemId,
    label: entry.item.label,
    metricValue: entry.metricValue,
    shareRatio: Math.round(entry.ratio * 10000) / 10000,
    allocatedFreightAmount: (entry.floored + bonusUnits[idx]) / scale,
  }));

  return {
    ok: true,
    allocationMethod,
    totalSharedFreightAmount,
    totalMetricValue,
    allocations,
    missingItemIds: [],
    question: null,
  };
}

export interface MultiQuoteAllocationInput {
  quoteId: string | null;
  supplierName: string;
  allocatedQty: number | null;
  unitCostVnd: number | null;
  freightAmountVnd: number | null;
  cashRequiredTodayVnd: number | null;
}

export interface MultiQuoteImportOptionResult {
  optionKind: 'single' | 'multi_factory' | 'split_batch';
  status: 'ready' | 'awaiting_confirmation';
  totalQuantity: number | null;
  totalCashRequiredTodayVnd: number | null;
  totalKnownCostVnd: number | null;
  blendedUnitCostVnd: number | null;
  shortfallQty: number | null;
  missingFields: string[];
  question: string | null;
}

/**
 * Giai đoạn 3.2: Ghép nhiều báo giá / chia đợt (import_options) thành một phương án tổng hợp.
 * Thiếu số lượng, đơn giá hàng, cước hoặc tiền chuyển hôm nay ở bất kỳ dòng nào -> giữ null kèm câu hỏi xác nhận.
 */
export function evaluateMultiQuoteImportOption(input: {
  optionKind: 'single' | 'multi_factory' | 'split_batch';
  targetQuantity?: number | null;
  allocations: ReadonlyArray<MultiQuoteAllocationInput>;
}): MultiQuoteImportOptionResult {
  const missingFields: string[] = [];
  if (!input.allocations || input.allocations.length === 0) {
    return {
      optionKind: input.optionKind,
      status: 'awaiting_confirmation',
      totalQuantity: null,
      totalCashRequiredTodayVnd: null,
      totalKnownCostVnd: null,
      blendedUnitCostVnd: null,
      shortfallQty: null,
      missingFields: ['Danh sách phân bổ báo giá'],
      question: 'Hãy thêm ít nhất một báo giá / đợt hàng vào phương án ghép.',
    };
  }

  let totalQty = 0;
  let totalCash = 0;
  let totalKnown = 0;

  for (const alloc of input.allocations) {
    const label = alloc.supplierName || alloc.quoteId || 'Xưởng';
    if (alloc.allocatedQty === null || !Number.isFinite(alloc.allocatedQty) || alloc.allocatedQty <= 0) {
      missingFields.push(`${label}: số lượng phân bổ`);
      continue;
    }
    if (alloc.unitCostVnd === null || !Number.isFinite(alloc.unitCostVnd) || alloc.unitCostVnd < 0) {
      missingFields.push(`${label}: đơn giá hàng (VND)`);
    }
    if (
      alloc.freightAmountVnd === null ||
      !Number.isFinite(alloc.freightAmountVnd) ||
      alloc.freightAmountVnd < 0
    ) {
      missingFields.push(`${label}: phí vận chuyển`);
    }
    if (
      alloc.cashRequiredTodayVnd === null ||
      !Number.isFinite(alloc.cashRequiredTodayVnd) ||
      alloc.cashRequiredTodayVnd < 0
    ) {
      missingFields.push(`${label}: phải chuyển hôm nay`);
    }

    totalQty += alloc.allocatedQty;
    if (
      alloc.unitCostVnd !== null &&
      Number.isFinite(alloc.unitCostVnd) &&
      alloc.freightAmountVnd !== null &&
      Number.isFinite(alloc.freightAmountVnd)
    ) {
      totalKnown += alloc.allocatedQty * alloc.unitCostVnd + alloc.freightAmountVnd;
    }
    if (alloc.cashRequiredTodayVnd !== null && Number.isFinite(alloc.cashRequiredTodayVnd)) {
      totalCash += alloc.cashRequiredTodayVnd;
    }
  }

  if (missingFields.length > 0 || totalQty <= 0) {
    return {
      optionKind: input.optionKind,
      status: 'awaiting_confirmation',
      totalQuantity: totalQty > 0 ? totalQty : null,
      totalCashRequiredTodayVnd: null,
      totalKnownCostVnd: null,
      blendedUnitCostVnd: null,
      shortfallQty:
        input.targetQuantity !== null && input.targetQuantity !== undefined && totalQty > 0
          ? Math.max(0, input.targetQuantity - totalQty)
          : null,
      missingFields,
      question: `Phương án ghép còn thiếu: ${missingFields.join('; ')}. Vui lòng bổ sung trước khi chốt.`,
    };
  }

  const roundedKnown = Math.round(totalKnown * 100) / 100;
  const roundedCash = Math.round(totalCash * 100) / 100;
  const blended = Math.round((roundedKnown / totalQty) * 100) / 100;
  const shortfallQty =
    input.targetQuantity !== null && input.targetQuantity !== undefined
      ? Math.max(0, input.targetQuantity - totalQty)
      : null;

  return {
    optionKind: input.optionKind,
    status: 'ready',
    totalQuantity: totalQty,
    totalCashRequiredTodayVnd: roundedCash,
    totalKnownCostVnd: roundedKnown,
    blendedUnitCostVnd: blended,
    shortfallQty,
    missingFields: [],
    question: null,
  };
}

export interface ReadyToSellStageInput {
  stageKey: string;
  stageLabel: string;
  minDays: number | null;
  maxDays: number | null;
  confirmedBy?: string | null;
}

export interface ReadyToSellStagesResult {
  readyToSellMinDays: number | null;
  readyToSellMaxDays: number | null;
  earliestReadyDate: string | null;
  latestReadyDate: string | null;
  latestOrderDeadlineIso: string | null;
  unconfirmedStages: string[];
  notice: string | null;
}

function addUtcDaysYmd(ymd: string, deltaDays: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Mục 7C (dòng 205) & Giai đoạn 3.2: Tính ngày sẵn sàng bán theo từng chặng
 * (xưởng -> điểm gom -> thông quan -> kho -> dùng được), có khoảng ngày và người xác nhận.
 * Chỉ có mốc hãng giao mà thiếu chặng thì để trống và thông báo rõ.
 */
export function calculateReadyToSellStages(input: {
  startDateIso?: string | null;
  targetReadyDateIso?: string | null;
  carrierDeliveryOnlyDays?: number | null;
  stages: ReadonlyArray<ReadyToSellStageInput>;
}): ReadyToSellStagesResult {
  if (!input.stages || input.stages.length === 0) {
    return {
      readyToSellMinDays: null,
      readyToSellMaxDays: null,
      earliestReadyDate: null,
      latestReadyDate: null,
      latestOrderDeadlineIso: null,
      unconfirmedStages: [],
      notice: input.carrierDeliveryOnlyDays
        ? 'Chỉ có mốc hãng giao — chưa đủ ngày từng chặng (xưởng, điểm gom, thông quan, kho kiểm dùng được) nên để trống ngày sẵn sàng bán.'
        : 'Chưa khai báo từng chặng thời gian để tính ngày sẵn sàng bán.',
    };
  }

  let minSum = 0;
  let maxSum = 0;
  const missingDaysLabels: string[] = [];
  const unconfirmedStages: string[] = [];

  for (const s of input.stages) {
    if (
      s.minDays === null ||
      s.maxDays === null ||
      !Number.isFinite(s.minDays) ||
      !Number.isFinite(s.maxDays) ||
      s.minDays < 0 ||
      s.maxDays < s.minDays
    ) {
      missingDaysLabels.push(s.stageLabel || s.stageKey);
      continue;
    }
    minSum += s.minDays;
    maxSum += s.maxDays;
    if (!s.confirmedBy || !s.confirmedBy.trim()) {
      unconfirmedStages.push(s.stageLabel || s.stageKey);
    }
  }

  if (missingDaysLabels.length > 0) {
    return {
      readyToSellMinDays: null,
      readyToSellMaxDays: null,
      earliestReadyDate: null,
      latestReadyDate: null,
      latestOrderDeadlineIso: null,
      unconfirmedStages,
      notice: `Thiếu khoảng ngày hợp lệ tại chặng: ${missingDaysLabels.join(', ')}.`,
    };
  }

  const earliestReadyDate = input.startDateIso
    ? addUtcDaysYmd(input.startDateIso, minSum)
    : null;
  const latestReadyDate = input.startDateIso
    ? addUtcDaysYmd(input.startDateIso, maxSum)
    : null;
  const latestOrderDeadlineIso = input.targetReadyDateIso
    ? addUtcDaysYmd(input.targetReadyDateIso, -maxSum)
    : null;

  return {
    readyToSellMinDays: minSum,
    readyToSellMaxDays: maxSum,
    earliestReadyDate,
    latestReadyDate,
    latestOrderDeadlineIso,
    unconfirmedStages,
    notice:
      unconfirmedStages.length > 0
        ? `Các chặng chưa ghi người xác nhận: ${unconfirmedStages.join(', ')}.`
        : null,
  };
}

export interface BatchCashEntryInput {
  id: string;
  entryDate: string;
  direction: 'outflow' | 'inflow';
  amount: number;
  category?: string | null;
}

export interface BatchCashDailyPoint {
  date: string;
  outflow: number;
  inflow: number;
  netDay: number;
  cumulativeBalance: number;
}

export interface BatchCashFlowResult {
  totalOutflow: number;
  totalInflow: number;
  netCashPosition: number;
  peakCapitalOutlay: number | null;
  peakCapitalDate: string | null;
  paybackDate: string | null;
  paybackDays: number | null;
  dailySeries: BatchCashDailyPoint[];
  warningNote: string;
}

function diffUtcDaysYmd(startYmd: string, endYmd: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(endYmd)) {
    return null;
  }
  const t1 = Date.parse(`${startYmd}T00:00:00Z`);
  const t2 = Date.parse(`${endYmd}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.round((t2 - t1) / 86_400_000);
}

/**
 * Module D (dòng 218) & Giai đoạn 3.3: Tổng hợp dòng tiền theo lô (chi ra, thu về, đỉnh vốn âm, hoàn vốn).
 * Dòng tiền chỉ phản ánh thanh khoản và vốn bị chôn; KHÔNG dùng doanh thu ngày làm lãi/lỗ từng đơn.
 */
export function evaluateBatchCashFlow(
  entries: ReadonlyArray<BatchCashEntryInput>
): BatchCashFlowResult {
  const warningNote =
    'Dòng tiền theo ngày chỉ dùng để theo dõi đỉnh vốn cần chuẩn bị và vốn bị chôn — không dùng doanh thu hay tiền thu theo ngày làm lãi lỗ từng đơn.';

  if (!entries || entries.length === 0) {
    return {
      totalOutflow: 0,
      totalInflow: 0,
      netCashPosition: 0,
      peakCapitalOutlay: null,
      peakCapitalDate: null,
      paybackDate: null,
      paybackDays: null,
      dailySeries: [],
      warningNote,
    };
  }

  const byDate = new Map<string, { outflow: number; inflow: number }>();
  for (const e of entries) {
    const ymd = (e.entryDate ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
    const amt = Number.isFinite(e.amount) && e.amount >= 0 ? e.amount : 0;
    const prev = byDate.get(ymd) ?? { outflow: 0, inflow: 0 };
    if (e.direction === 'outflow') prev.outflow += amt;
    else prev.inflow += amt;
    byDate.set(ymd, prev);
  }

  const sortedDates = [...byDate.keys()].sort((a, b) => a.localeCompare(b));
  if (sortedDates.length === 0) {
    return {
      totalOutflow: 0,
      totalInflow: 0,
      netCashPosition: 0,
      peakCapitalOutlay: null,
      peakCapitalDate: null,
      paybackDate: null,
      paybackDays: null,
      dailySeries: [],
      warningNote,
    };
  }

  let totalOutflow = 0;
  let totalInflow = 0;
  let cumulative = 0;
  let minCumulative = 0;
  let peakCapitalDate: string | null = null;
  let firstOutflowDate: string | null = null;
  let hadNegativeCum = false;
  let paybackDate: string | null = null;

  const dailySeries: BatchCashDailyPoint[] = [];

  for (const date of sortedDates) {
    const day = byDate.get(date)!;
    totalOutflow += day.outflow;
    totalInflow += day.inflow;
    if (day.outflow > 0 && !firstOutflowDate) {
      firstOutflowDate = date;
    }

    const netDay = Math.round((day.inflow - day.outflow) * 100) / 100;
    cumulative = Math.round((cumulative + netDay) * 100) / 100;

    if (cumulative < minCumulative) {
      minCumulative = cumulative;
      peakCapitalDate = date;
    }
    if (cumulative < 0) {
      hadNegativeCum = true;
    } else if (hadNegativeCum && !paybackDate && cumulative >= 0) {
      paybackDate = date;
    }

    dailySeries.push({
      date,
      outflow: Math.round(day.outflow * 100) / 100,
      inflow: Math.round(day.inflow * 100) / 100,
      netDay,
      cumulativeBalance: cumulative,
    });
  }

  const peakCapitalOutlay = minCumulative < 0 ? Math.round(-minCumulative * 100) / 100 : 0;
  const paybackDays =
    firstOutflowDate && paybackDate ? diffUtcDaysYmd(firstOutflowDate, paybackDate) : null;

  return {
    totalOutflow: Math.round(totalOutflow * 100) / 100,
    totalInflow: Math.round(totalInflow * 100) / 100,
    netCashPosition: cumulative,
    peakCapitalOutlay,
    peakCapitalDate,
    paybackDate,
    paybackDays,
    dailySeries,
    warningNote,
  };
}
