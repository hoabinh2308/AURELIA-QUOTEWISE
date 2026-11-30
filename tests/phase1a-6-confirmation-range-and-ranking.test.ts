import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1A.6 — Trạng thái "Chờ xác nhận", giá vốn dạng khoảng, bỏ hệ số ×0,85, và "Xếp hạng tham khảo" ẩn mặc định', () => {
  it('defines nullable contingency_percent (no default money/percent) on procurement_batches in schema.sql and migrations', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);
    const batches = catalog.tables['public.procurement_batches'];
    expect(batches.columns.contingency_percent).toBeDefined();
    expect(batches.columns.contingency_percent.nullable).toBe(true);
    expect(batches.columns.contingency_percent.defaultExpr).toBeNull();
  });

  it('removes ×0.85 provisional penalty, sets confirmationState = pending_confirmation, and computes landedCostRange', async () => {
    const engine = await import('@/lib/economics-engine');

    const engineSrc = fs.readFileSync(
      path.join(root, 'src', 'lib', 'economics-engine.ts'),
      'utf8'
    );
    expect(engineSrc).not.toContain('0.85');

    const batch = {
      procurementMode: 'regular_restock' as const,
      targetQuantity: 100,
      usableInventory: 0,
      unitLabel: 'cái',
      expectedSellingPrice: null,
      platformFeePercent: null,
      maxDepositBudget: null,
      requiredDeliveryDate: null,
      contingencyPercent: 5, // do người dùng tự nhập trong ca test
      weights: { cost: 60, deposit: 20, speed: 20 },
    };

    const confirmedQuote = {
      id: 'q-conf',
      supplierName: 'Xưởng Đã Xác Nhận',
      unitPrice: 60000,
      quotedUnit: 'cái',
      moq: 100,
      priceTiers: [],
      shippingFee: 400000,
      shippingStatus: 'confirmed' as const,
      vatPercent: null,
      vatStatus: 'included' as const,
      depositPercent: 50,
      depositBase: 'goods_only' as const,
      estimatedDeliveryDate: '2026-12-10',
      leadTimeDays: 7,
      deliveryStatus: 'confirmed' as const,
      commercialRiskFlags: [],
      isReviewedByUser: true,
      costLines: [
        {
          id: 'cl-est',
          costType: 'inspection' as const,
          label: 'Kiểm đếm ước tính',
          calcMethod: 'fixed_total' as const,
          amount: 200000,
          ratePercent: null,
          status: 'estimated' as const,
          collectTiming: 'on_shipment' as const,
          isFromPrice: false,
        },
      ],
    };

    const pendingQuote = {
      ...confirmedQuote,
      id: 'q-pend',
      supplierName: 'Xưởng Chưa Rõ Ship',
      shippingFee: null,
      shippingStatus: 'unconfirmed' as const,
      costLines: [],
    };

    const evaluated = engine.evaluateBatchQuotes(batch, [confirmedQuote, pendingQuote]);
    const rConf = evaluated.find((r) => r.quoteId === 'q-conf')!;
    const rPend = evaluated.find((r) => r.quoteId === 'q-pend')!;

    expect(rConf.confirmationState).toBe('confirmed');
    expect(rPend.confirmationState).toBe('pending_confirmation');

    // Không bị nhân 0.85: nếu chỉ có 1 báo giá tạm tính thì điểm tham khảo đạt tối đa 100 (thay vì 85)
    const [singlePend] = engine.evaluateBatchQuotes(batch, [pendingQuote]);
    expect(singlePend.weightedScore).toBe(100);

    // Giá vốn dạng khoảng:
    // Phần đã xác nhận = 6.000.000 + 400.000 = 6.400.000 (64.000 đ/SP)
    // Cộng khoản ước tính 200.000 = 6.600.000, cộng dự phòng 5% trên 6.600.000 (330.000) = 6.930.000 (69.300 đ/SP)
    expect(rConf.landedCostRange).toEqual({
      confirmedTotal: 6_400_000,
      confirmedPerUnit: 64_000,
      estimatedExtraTotal: 200_000,
      contingencyAmount: 330_000,
      upperBoundTotal: 6_930_000,
      upperBoundPerUnit: 69_300,
      hasRange: true,
    });
  });

  it('sorts by unit cost or cash today by default, groups pending_confirmation separately, and hides "Xếp hạng tham khảo" by default in UI', async () => {
    const engine = await import('@/lib/economics-engine');

    const batch = {
      procurementMode: 'regular_restock' as const,
      targetQuantity: 100,
      usableInventory: 0,
      unitLabel: 'cái',
      expectedSellingPrice: null,
      platformFeePercent: null,
      maxDepositBudget: null,
      requiredDeliveryDate: null,
      weights: { cost: 60, deposit: 20, speed: 20 },
    };

    const evaluated = engine.evaluateBatchQuotes(batch, [
      {
        id: 'q-pending-cheaper',
        supplierName: 'Xưởng Chờ Xác Nhận',
        unitPrice: 50000,
        quotedUnit: 'cái',
        moq: 100,
        priceTiers: [],
        shippingFee: null,
        shippingStatus: 'unconfirmed',
        vatPercent: null,
        vatStatus: 'included',
        depositPercent: 30,
        depositBase: 'goods_only',
        estimatedDeliveryDate: '2026-12-10',
        leadTimeDays: 5,
        deliveryStatus: 'confirmed',
        commercialRiskFlags: [],
        isReviewedByUser: false,
      },
      {
        id: 'q-conf-high-cash',
        supplierName: 'Xưởng Rẻ Nhưng Cọc Cao',
        unitPrice: 58000,
        quotedUnit: 'cái',
        moq: 100,
        priceTiers: [],
        shippingFee: 200000,
        shippingStatus: 'confirmed',
        vatPercent: null,
        vatStatus: 'included',
        depositPercent: 80,
        depositBase: 'goods_only',
        estimatedDeliveryDate: '2026-12-10',
        leadTimeDays: 5,
        deliveryStatus: 'confirmed',
        commercialRiskFlags: [],
        isReviewedByUser: true,
      },
      {
        id: 'q-conf-low-cash',
        supplierName: 'Xưởng Nhẹ Cọc Hơn',
        unitPrice: 62000,
        quotedUnit: 'cái',
        moq: 100,
        priceTiers: [],
        shippingFee: 200000,
        shippingStatus: 'confirmed',
        vatPercent: null,
        vatStatus: 'included',
        depositPercent: 30,
        depositBase: 'goods_only',
        estimatedDeliveryDate: '2026-12-10',
        leadTimeDays: 5,
        deliveryStatus: 'confirmed',
        commercialRiskFlags: [],
        isReviewedByUser: true,
      },
    ]);

    const byCost = engine.sortEvaluatedQuotes(evaluated, 'unit_cost_asc');
    // Phương án đủ xác nhận luôn đứng trước nhóm Chờ xác nhận
    expect(byCost.map((x) => x.quoteId)).toEqual([
      'q-conf-high-cash',
      'q-conf-low-cash',
      'q-pending-cheaper',
    ]);

    const byCash = engine.sortEvaluatedQuotes(evaluated, 'cash_today_asc');
    expect(byCash.map((x) => x.quoteId)).toEqual([
      'q-conf-low-cash',
      'q-conf-high-cash',
      'q-pending-cheaper',
    ]);

    const matrixSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'batches', 'ComparisonMatrix.tsx'),
      'utf8'
    );
    const controlSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'batches', 'EconomicsControlBar.tsx'),
      'utf8'
    );
    expect(matrixSrc).toContain('Chờ xác nhận');
    expect(matrixSrc).toContain('Xếp hạng tham khảo');
    expect(matrixSrc).not.toContain('0.85');
    expect(controlSrc).toContain('Xếp hạng tham khảo');
  });
});
