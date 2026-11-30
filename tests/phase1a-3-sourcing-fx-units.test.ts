import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1A.3 — Sourcing presets, user_profiles, standard unit conversions, and FX ±3% scenarios (Ca 19)', () => {
  it('defines user_profiles and sourcing/FX columns on batches and quotes in schema.sql and migrations', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    const profiles = catalog.tables['public.user_profiles'];
    expect(profiles).toBeDefined();
    expect(profiles.rlsEnabled).toBe(true);
    expect(profiles.columns.sourcing_types).toBeDefined();
    expect(profiles.columns.ui_mode).toBeDefined();
    expect(profiles.columns.onboarding_completed).toBeDefined();

    const batches = catalog.tables['public.procurement_batches'];
    expect(batches.columns.sourcing_scope).toBeDefined();
    expect(batches.columns.origin_country_code).toBeDefined();
    expect(batches.columns.default_currency).toBeDefined();

    const quotes = catalog.tables['public.supplier_quotes'];
    expect(quotes.columns.currency).toBeDefined();
    expect(quotes.columns.fx_rate).toBeDefined();
    expect(quotes.columns.fx_rate_date).toBeDefined();
    expect(quotes.columns.fx_rate_source).toBeDefined();
  });

  it('Ca nghiệm thu 19: 20 × 15 × 10 inch -> 50,8 × 38,1 × 25,4 cm (49.161,192 cm³); 10 lb -> 4,5359237 kg; chọn Mỹ gợi ý USD & lb/inch; nước chưa có không mặc định NDT; kịch bản tỷ giá ±3%', async () => {
    const engine = await import('@/lib/economics-engine');
    const presets = await import('@/lib/sourcing-presets');

    expect(engine.CM_PER_INCH).toBe(2.54);
    expect(engine.KG_PER_LB).toBe(0.45359237);

    // 20 × 15 × 10 inch -> 50.8 × 38.1 × 25.4 cm = 49161.192 cm³
    const dims = engine.convertDimensionsToCm({
      length: 20,
      width: 15,
      height: 10,
      unit: 'inch',
    });
    expect(dims.lengthCm).toBeCloseTo(50.8, 6);
    expect(dims.widthCm).toBeCloseTo(38.1, 6);
    expect(dims.heightCm).toBeCloseTo(25.4, 6);
    expect(dims.volumeCm3).toBeCloseTo(49161.192, 6);

    // 10 lb -> 4.5359237 kg
    const weightKg = engine.convertWeightToKg(10, 'lb');
    expect(weightKg).toBeCloseTo(4.5359237, 8);

    // Chọn nước Mỹ -> gợi ý USD và lb/inch
    const usPreset = presets.getSourcingPreset('US');
    expect(usPreset).toEqual({
      code: 'US',
      label: 'Mỹ',
      scope: 'foreign',
      currency: 'USD',
      weightUnit: 'lb',
      lengthUnit: 'inch',
    });

    // Nước chưa có trong danh sách ('OTHER' hoặc mã lạ) -> người dùng tự chọn, KHÔNG mặc định CNY/NDT!
    const unknownPreset = presets.getSourcingPreset('BR');
    expect(unknownPreset.currency).toBeNull();
    expect(unknownPreset.currency).not.toBe('CNY');
    expect(unknownPreset.weightUnit).toBeNull();
    expect(unknownPreset.lengthUnit).toBeNull();

    // Thiếu tỷ giá ngoại tệ -> không đoán, để null kèm câu hỏi
    const missingFx = engine.convertForeignCurrencyToVnd({
      amount: 1000,
      currency: 'USD',
      fxRate: null,
      fxRateDate: null,
      fxRateSource: null,
    });
    expect(missingFx.baseVnd).toBeNull();
    expect(missingFx.missingFx).toBe(true);
    expect(missingFx.question).toBeTruthy();

    // Tỷ giá do shop nhập kèm ngày & nguồn -> có kịch bản ±3%
    const fxScenario = engine.convertForeignCurrencyToVnd({
      amount: 1000,
      currency: 'USD',
      fxRate: 25400,
      fxRateDate: '2026-11-25',
      fxRateSource: 'Vietcombank bán chuyển khoản',
    });
    expect(fxScenario.baseVnd).toBe(25400000);
    expect(fxScenario.lowMinus3PctVnd).toBe(25400000 * 0.97);
    expect(fxScenario.highPlus3PctVnd).toBe(25400000 * 1.03);
    expect(fxScenario.fxRateDate).toBe('2026-11-25');
    expect(fxScenario.fxRateSource).toBe('Vietcombank bán chuyển khoản');

    // End-to-end evaluateBatchQuotes cho lô nhập Mỹ (USD, 20x15x10 inch, 10 lb, hệ số quy đổi 5000)
    const evalResults = engine.evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 50,
        usableInventory: 0,
        unitLabel: 'hộp',
        expectedSellingPrice: null,
        platformFeePercent: null,
        maxDepositBudget: null,
        requiredDeliveryDate: null,
        actualWeightKg: weightKg,
        dimensionsCm: {
          lengthCm: dims.lengthCm,
          widthCm: dims.widthCm,
          heightCm: dims.heightCm,
        },
        freightRateLines: [
          {
            id: 'us-vn-air',
            carrierName: 'Forwarder US-VN',
            destination: 'TP.HCM',
            tierBasis: 'weight_kg',
            minValue: 1,
            maxValue: 50,
            boundaryRule: 'both_inclusive',
            chargeMethod: 'volumetric_weight',
            volumetricDivisor: 5000,
            unitRate: 220000,
            currency: 'VND',
            isFromPrice: false,
            status: 'confirmed',
          },
        ],
        destinationWarehouse: 'TP.HCM',
        weights: { cost: 60, deposit: 20, speed: 20 },
      },
      [
        {
          id: 'q-us-1',
          supplierName: 'Austin Supplement Lab',
          unitPrice: 12,
          currency: 'USD',
          fxRate: 25400,
          fxRateDate: '2026-11-25',
          fxRateSource: 'Vietcombank',
          quotedUnit: 'hộp',
          moq: 50,
          priceTiers: [],
          depositPercent: 50,
          depositBase: 'goods_only',
          estimatedDeliveryDate: null,
          leadTimeDays: 14,
          deliveryStatus: 'confirmed',
          shippingFee: null,
          shippingStatus: 'included',
          vatPercent: null,
          vatStatus: 'included',
          commercialRiskFlags: [],
          isReviewedByUser: true,
        },
      ]
    );

    expect(evalResults).toHaveLength(1);
    const res = evalResults[0];
    // 50 * 12 USD * 25,400 = 15,240,000 VND goodsCost
    expect(res.goodsCost).toBe(15240000);
    // Volumetric weight = 49,161.192 / 5,000 = 9.8322384 kg -> freight = 9.8322384 * 220,000 = 2,163,092 VND (rounded)
    expect(res.shippingCost).toBeGreaterThan(2160000);
    expect(res.fxSensitivityRange).not.toBeNull();
    expect(res.fxSensitivityRange!.lowMinus3PctTotal).toBeLessThan(res.totalKnownCost!);
    expect(res.fxSensitivityRange!.highPlus3PctTotal).toBeGreaterThan(res.totalKnownCost!);
  });

  it('wires 5-question OnboardingModal and per-batch sourcing selection without prefilled money', () => {
    const onboardingSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'onboarding', 'OnboardingModal.tsx'),
      'utf8'
    );
    expect(onboardingSrc).toContain('1. Bạn đã bán hàng online chưa?');
    expect(onboardingSrc).toContain('2. Bạn đã nhập khoảng mấy đợt hàng?');
    expect(onboardingSrc).toContain('3. Bạn thường nhập hàng từ đâu?');
    expect(onboardingSrc).toContain('4. Mức vốn dự kiến mỗi lần nhập');
    expect(onboardingSrc).toContain('5. Bạn muốn QuoteWise giúp việc gì trước?');
    expect(onboardingSrc).toContain('Bỏ qua');
    expect(onboardingSrc).not.toContain('Đang dùng chế độ');
    expect(onboardingSrc).not.toContain("ui_mode: 'basic'");
  });
});
