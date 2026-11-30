import { describe, expect, it } from 'vitest';
import {
  calculateQuickLandedCost,
  calculateRequiredQuantity,
  evaluateBatchQuotes,
  formatVND,
  getDefaultWeightsForMode,
  resolveTieredPrice,
  type BatchConstraints,
  type QuoteInput,
} from '@/lib/economics-engine';

const makeBatch = (overrides: Partial<BatchConstraints> = {}): BatchConstraints => ({
  procurementMode: 'starter_test',
  targetQuantity: 200,
  usableInventory: 50,
  unitLabel: 'cái',
  expectedSellingPrice: 150000,
  platformFeePercent: 10,
  maxDepositBudget: 5000000,
  requiredDeliveryDate: '2026-12-20',
  weights: { cost: 35, deposit: 50, speed: 15 },
  ...overrides,
});

const makeQuote = (overrides: Partial<QuoteInput> = {}): QuoteInput => ({
  id: 'quote-1',
  supplierName: 'Xưởng A',
  unitPrice: 70000,
  quotedUnit: 'cái',
  moq: 100,
  priceTiers: [],
  shippingFee: 300000,
  shippingStatus: 'confirmed',
  vatPercent: 8,
  vatStatus: 'confirmed',
  depositPercent: 30,
  depositBase: 'goods_only',
  estimatedDeliveryDate: '2026-12-15',
  leadTimeDays: 7,
  deliveryStatus: 'confirmed',
  commercialRiskFlags: [],
  isReviewedByUser: true,
  ...overrides,
});

describe('economics-engine', () => {
  describe('getDefaultWeightsForMode', () => {
    it('returns weights summing to 100 for every procurement mode', () => {
      for (const mode of ['starter_test', 'regular_restock', 'campaign_urgent'] as const) {
        const w = getDefaultWeightsForMode(mode);
        expect(w.cost + w.deposit + w.speed).toBe(100);
      }
      expect(getDefaultWeightsForMode('starter_test')).toEqual({ cost: 35, deposit: 50, speed: 15 });
      expect(getDefaultWeightsForMode('regular_restock')).toEqual({ cost: 60, deposit: 20, speed: 20 });
      expect(getDefaultWeightsForMode('campaign_urgent')).toEqual({ cost: 30, deposit: 20, speed: 50 });
    });
  });

  describe('calculateRequiredQuantity', () => {
    it('computes max(0, target - usable) and handles negative or non-integer inputs', () => {
      expect(calculateRequiredQuantity(200, 50)).toBe(150);
      expect(calculateRequiredQuantity(50, 120)).toBe(0);
      expect(calculateRequiredQuantity(-10, 20)).toBe(0);
      expect(calculateRequiredQuantity(100.9, 20.4)).toBe(80);
      expect(calculateRequiredQuantity(Number.NaN, 10)).toBe(0);
    });
  });

  describe('resolveTieredPrice', () => {
    it('returns baseUnitPrice when priceTiers is empty', () => {
      expect(resolveTieredPrice(150, 75000, [])).toEqual({
        appliedUnitPrice: 75000,
        tierSweetSpot: null,
      });
    });

    it('applies matching quantity tier and suggests sweet spot when within 35% stretch', () => {
      const tiers = [
        { min_qty: 200, unit_price: 62000 },
        { min_qty: 50, unit_price: 70000 },
        { min_qty: 500, unit_price: 55000 },
      ];

      // 160 units -> applies 50+ tier (70,000); next tier 200 requires +40 units (25% <= 35%)
      const res = resolveTieredPrice(160, 75000, tiers);
      expect(res.appliedUnitPrice).toBe(70000);
      expect(res.tierSweetSpot).toEqual({
        nextTierMinQty: 200,
        nextTierUnitPrice: 62000,
        additionalUnitsNeeded: 40,
        unitPriceSavings: 8000,
        extraCapitalRequired: 200 * 62000 - 160 * 70000, // 12,400,000 - 11,200,000 = 1,200,000
      });
    });

    it('does not suggest sweet spot when next tier requires more than 35% extra units', () => {
      const tiers = [
        { min_qty: 50, unit_price: 70000 },
        { min_qty: 200, unit_price: 62000 },
      ];
      const res = resolveTieredPrice(100, 70000, tiers);
      expect(res.appliedUnitPrice).toBe(70000);
      expect(res.tierSweetSpot).toBeNull();
    });
  });

  describe('evaluateBatchQuotes', () => {
    it('calculates landed cost, VAT, deposit, unit profit, and breakeven accurately', () => {
      // Required = 200 - 50 = 150 units; MOQ = 100 -> effectiveQuantity = 150
      // Goods = 150 * 70,000 = 10,500,000
      // Shipping = 300,000
      // VAT 8% on (10,500,000 + 300,000) = 864,000
      // Total Landed = 11,664,000 -> Landed/unit = 77,760
      // Deposit 30% goods_only = 3,150,000 (<= 5,000,000 budget)
      // Net selling = 150,000 * 0.9 = 135,000 -> Gross profit/unit = 57,240
      const [r] = evaluateBatchQuotes(makeBatch(), [makeQuote()]);

      expect(r.requiredQuantity).toBe(150);
      expect(r.effectiveQuantity).toBe(150);
      expect(r.excessMoqUnits).toBe(0);
      expect(r.goodsCost).toBe(10500000);
      expect(r.shippingCost).toBe(300000);
      expect(r.vatCost).toBe(864000);
      expect(r.totalLandedCost).toBe(11664000);
      expect(r.landedCostPerUnit).toBe(77760);
      expect(r.depositAmount).toBe(3150000);
      expect(r.depositBudgetExceeded).toBe(false);
      expect(r.netSellingPricePerUnit).toBe(135000);
      expect(r.unitGrossProfit).toBe(57240);
      expect(r.totalExpectedProfit).toBe(57240 * 150);
      expect(r.depositBreakevenUnits).toBe(Math.ceil(3150000 / 135000));
      expect(r.isProvisional).toBe(false);
      expect(r.missingItems).toEqual([]);
    });

    it('flags excess MOQ, unconfirmed terms, unit mismatch, budget overrun, and late delivery', () => {
      const [r] = evaluateBatchQuotes(
        makeBatch({ maxDepositBudget: 2000000, requiredDeliveryDate: '2026-12-10' }),
        [
          makeQuote({
            moq: 250, // required is 150 -> excess 100
            quotedUnit: 'tá',
            shippingStatus: 'unconfirmed',
            shippingFee: null,
            vatStatus: 'unconfirmed',
            vatPercent: null,
            depositPercent: 50,
            depositBase: 'unconfirmed',
            estimatedDeliveryDate: '2026-12-14', // 4 days late
            commercialRiskFlags: [
              {
                category: 'return_policy',
                severity: 'high',
                source_quote: 'Không đổi trả sau 24h',
                warning: 'Thời hạn kiểm hàng quá ngắn',
                negotiation_tip: 'Đề nghị nâng thời gian kiểm hàng lên 3 ngày làm việc',
              },
            ],
          }),
        ]
      );

      expect(r.effectiveQuantity).toBe(250);
      expect(r.excessMoqUnits).toBe(100);
      expect(r.isProvisional).toBe(true);
      expect(r.isDepositProvisional).toBe(true);
      expect(r.missingItems).toContain('Phí giao hàng');
      expect(r.missingItems).toContain('Thuế VAT');
      expect(r.missingItems).toContain('Cơ sở tính cọc (trên tiền hàng hay tổng đơn)');
      expect(r.missingItems.some((m) => m.includes('Quy đổi đơn vị'))).toBe(true);
      expect(r.depositBudgetExceeded).toBe(true);
      expect(r.depositOverBudgetAmount).toBe(250 * 70000 * 0.5 - 2000000);
      expect(r.isDeliveryOnTime).toBe(false);
      expect(r.daysUntilDeadline).toBe(-4);
      expect(r.negotiationQuestions).toContain('Đề nghị nâng thời gian kiểm hàng lên 3 ngày làm việc');
    });

    it('keeps landedCostPerUnit and weightedScore null when unitPrice is missing', () => {
      const [r] = evaluateBatchQuotes(makeBatch(), [
        makeQuote({ unitPrice: null, priceTiers: [] }),
      ]);

      expect(r.appliedUnitPrice).toBeNull();
      expect(r.goodsCost).toBeNull();
      expect(r.totalLandedCost).toBeNull();
      expect(r.landedCostPerUnit).toBeNull();
      expect(r.weightedScore).toBeNull();
      expect(r.missingItems).toContain('Đơn giá');
    });

    it('ranks cheaper, lower-deposit, faster confirmed quotes higher than expensive quotes', () => {
      const results = evaluateBatchQuotes(makeBatch(), [
        makeQuote({ id: 'q-fast-cheap', unitPrice: 60000, depositPercent: 20, estimatedDeliveryDate: '2026-12-12' }),
        makeQuote({ id: 'q-slow-costly', unitPrice: 85000, depositPercent: 60, estimatedDeliveryDate: '2026-12-19' }),
      ]);

      expect(results[0].weightedScore).not.toBeNull();
      expect(results[1].weightedScore).not.toBeNull();
      expect(results[0].weightedScore!).toBeGreaterThan(results[1].weightedScore!);
    });
  });

  describe('calculateQuickLandedCost and formatVND', () => {
    it('tracks missing shipping and VAT components explicitly', () => {
      const res = calculateQuickLandedCost({
        unitPrice: 50000,
        quantity: 20,
        shippingFee: null,
        vatPercent: null,
      });
      expect(res).toEqual({
        goodsCost: 1000000,
        shippingCost: 0,
        vatCost: 0,
        totalLandedCost: 1000000,
        landedCostPerUnit: 50000,
        missingComponents: ['phí giao hàng', 'thuế VAT'],
      });
      expect(formatVND(1000000)).toMatch(/1\.000\.000\s*đ/);
    });
  });
});
