import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1A.4 — Trần giá vốn, dòng phí bán cùng cơ sở & Máy tính nhanh chế độ Cơ bản (Ca 4 & Ca 12)', () => {
  it('defines target_profit_per_unit and selling_fee_lines on procurement_batches in schema.sql and migrations', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);
    const batches = catalog.tables['public.procurement_batches'];
    expect(batches.columns.target_profit_per_unit).toBeDefined();
    expect(batches.columns.selling_fee_lines).toBeDefined();
  });

  it('Ca nghiệm thu 4 (số giả định): bán 300.000, phí sàn 100.000, chi phí khác 65.000, lãi mục tiêu 40.000 -> trần giá vốn 95.000 đ', async () => {
    const engine = await import('@/lib/economics-engine');

    const res = engine.calculateMaxAllowableLandedCost({
      sellingPrice: 300_000,
      platformFeeAmount: 100_000,
      otherSellingCosts: 65_000,
      targetProfitPerUnit: 40_000,
    });

    expect(res.maxAllowableLandedCost).toBe(95_000);
    expect(res.questions).toHaveLength(0);
  });

  it('Ca nghiệm thu 12 (số kiểm thử tự đặt): bán 200.000, phí sàn 60.000, chi phí khác 30.000, lãi mục tiêu 20.000 -> trần 90.000 đ; đổi lãi mục tiêu về 0 -> 110.000 đ', async () => {
    const engine = await import('@/lib/economics-engine');

    const withTargetProfit = engine.calculateMaxAllowableLandedCost({
      sellingPrice: 200_000,
      platformFeeAmount: 60_000,
      otherSellingCosts: 30_000,
      targetProfitPerUnit: 20_000,
    });
    expect(withTargetProfit.maxAllowableLandedCost).toBe(90_000);

    const zeroTargetProfit = engine.calculateMaxAllowableLandedCost({
      sellingPrice: 200_000,
      platformFeeAmount: 60_000,
      otherSellingCosts: 30_000,
      targetProfitPerUnit: 0,
    });
    expect(zeroTargetProfit.maxAllowableLandedCost).toBe(110_000);
  });

  it('groups selling fee percentages strictly by the same basis and never guesses missing platform fee as 0', async () => {
    const engine = await import('@/lib/economics-engine');

    // Thiếu phí sàn -> trả về null kèm câu hỏi, tuyệt đối không điền 0
    const missingFee = engine.calculateMaxAllowableLandedCost({
      sellingPrice: 200_000,
      platformFeeAmount: null,
      platformFeePercent: null,
      otherSellingCosts: null,
      targetProfitPerUnit: 20_000,
    });
    expect(missingFee.maxAllowableLandedCost).toBeNull();
    expect(missingFee.questions.some((q: string) => /phí sàn|phí bán/i.test(q))).toBe(true);

    // Dòng phí bán theo từng cơ sở khác nhau: listed_price (200k), customer_paid (180k), fixed_per_order (5k)
    const feeEval = engine.evaluateSellingFeeLines({
      listedPrice: 200_000,
      customerPaid: 180_000,
      settlementAmount: null,
      lines: [
        { id: 'f1', label: 'Hoa hồng ngành hàng', basis: 'listed_price', ratePercent: 8, payer: 'shop' },
        { id: 'f2', label: 'Phí chương trình hoàn xu', basis: 'listed_price', ratePercent: 4, payer: 'shop' },
        { id: 'f3', label: 'Phí thanh toán', basis: 'customer_paid', ratePercent: 5, payer: 'shop' },
        { id: 'f4', label: 'Hộp đóng gói', basis: 'fixed_per_order', fixedAmount: 5_000, payer: 'shop' },
      ],
    });

    // listed_price group = 12% of 200,000 = 24,000
    // customer_paid group = 5% of 180,000 = 9,000
    // fixed_per_order = 5,000
    // Total = 38,000 (NOT (8%+4%+5%)*200k = 34k!)
    expect(feeEval.groupedPercentByBasis.listed_price).toBe(12);
    expect(feeEval.groupedPercentByBasis.customer_paid).toBe(5);
    expect(feeEval.totalShopSellingFee).toBe(38_000);
  });

  it('evaluates Basic Mode quick calculator live (empty -> null, trial vs bulk comparison, provisional missing note)', async () => {
    const engine = await import('@/lib/economics-engine');

    const empty = engine.evaluateBasicQuickCalculator({
      unitImportPrice: null,
      quantity: null,
      shippingFee: null,
      sellingPrice: null,
      platformFeePercent: null,
      platformFeeAmount: null,
      otherSellingCostsPerUnit: null,
      targetProfitPerUnit: null,
      availableCapital: null,
    });
    expect(empty.landedCostPerUnit).toBeNull();
    expect(empty.maxAllowableLandedCost).toBeNull();

    const active = engine.evaluateBasicQuickCalculator({
      unitImportPrice: 30_000,
      quantity: 200,
      shippingFee: null,
      sellingPrice: 120_000,
      platformFeePercent: 25,
      platformFeeAmount: null,
      otherSellingCostsPerUnit: 10_000,
      targetProfitPerUnit: 20_000,
      availableCapital: 5_000_000,
      bulkQuantity: 1000,
      bulkUnitImportPrice: 25_000,
    });
    expect(active.landedCostPerUnit).toBe(30_000);
    expect(active.totalImportCashNeeded).toBe(6_000_000);
    expect(active.exceedsAvailableCapital).toBe(true);
    expect(active.capitalShortfall).toBe(1_000_000);
    // Max allowable = 120,000 - 30,000 (25%) - 10,000 - 20,000 = 60,000
    expect(active.maxAllowableLandedCost).toBe(60_000);
    expect(active.missingImportComponents.length).toBeGreaterThan(0);
    expect(active.trialVsBulk).toEqual({
      trialTotalCapital: 6_000_000,
      bulkTotalCapital: 25_000_000,
      extraCapitalForBulk: 19_000_000,
      unitPriceSavings: 5_000,
    });
  });
});
