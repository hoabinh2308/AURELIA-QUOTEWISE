import type { QuoteInput } from '@/lib/economics-engine';
import { sanitizePayeeNameWithoutBankAccount } from '@/lib/privacy-sanitizer';
import { normalizeUnitLabel } from '@/lib/unit-normalizer';
import type { FieldProvenanceMap, Quote } from '@/types/database';

function isUnconfirmedInferred(
  prov: FieldProvenanceMap | undefined,
  field: string
): boolean {
  const entry = prov?.[field];
  if (!entry) return false;
  return entry.certainty === 'inferred' && entry.confirmed_by_user !== true;
}

export function toInput(q: Quote): QuoteInput {
  const prov = q.field_provenance;

  const unconfirmedInferredFields: string[] = [];
  const check = (field: string, label: string): boolean => {
    const blocked = isUnconfirmedInferred(prov, field);
    if (blocked) unconfirmedInferredFields.push(label);
    return blocked;
  };

  const blockUnitPrice = check('unit_price', 'Đơn giá (AI ước lượng, cần xác nhận)');
  const blockMoq = check('moq', 'MOQ (AI ước lượng, cần xác nhận)');
  const blockFxRate =
    (q.currency ?? 'VND') !== 'VND' && check('fx_rate', 'Tỷ giá (AI ước lượng, cần xác nhận)');
  const blockShip = check('shipping_fee', 'Phí giao hàng (AI ước lượng, cần xác nhận)');
  const blockVat = check('vat_percent', 'Thuế VAT (AI ước lượng, cần xác nhận)');
  const blockDeposit = check('deposit_percent', 'Tỷ lệ cọc (AI ước lượng, cần xác nhận)');
  const blockDelivery = check('estimated_delivery_date', 'Ngày giao hàng (AI ước lượng, cần xác nhận)');

  return {
    id: q.id,
    supplierName: q.supplier_name,
    sellerType: q.seller_type ?? 'unknown',
    payeeName: sanitizePayeeNameWithoutBankAccount(q.payee_name).payeeName,
    inspectionPlan: q.inspection_plan ?? null,
    unitPrice: blockUnitPrice ? null : q.unit_price,
    currency: q.currency ?? 'VND',
    fxRate: blockFxRate ? null : (q.fx_rate ?? null),
    fxRateDate: q.fx_rate_date ?? null,
    fxRateSource: q.fx_rate_source ?? null,
    quotedUnit: normalizeUnitLabel(q.quoted_unit),
    conversionFactor: q.conversion_factor ?? null,
    moq: blockMoq ? null : q.moq,
    priceTiers: blockUnitPrice ? [] : q.price_tiers,
    shippingFee: blockShip ? null : q.shipping_fee,
    shippingStatus: blockShip ? 'unconfirmed' : q.shipping_status,
    vatPercent: blockVat ? null : q.vat_percent,
    vatStatus: blockVat ? 'unconfirmed' : q.vat_status,
    depositPercent: blockDeposit ? null : q.deposit_percent,
    depositBase: blockDeposit ? 'unconfirmed' : q.deposit_base,
    depositVariants: Array.isArray(q.deposit_variants) ? q.deposit_variants : [],
    estimatedDeliveryDate: blockDelivery ? null : q.estimated_delivery_date,
    leadTimeDays: blockDelivery ? null : q.lead_time_days,
    deliveryStatus: blockDelivery ? 'unconfirmed' : q.delivery_status,
    commercialRiskFlags: q.commercial_risk_flags,
    isReviewedByUser: q.is_reviewed_by_user,
    unconfirmedInferredFields,
  };
}
