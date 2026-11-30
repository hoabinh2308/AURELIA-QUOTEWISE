import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1A.2 — quote_cost_lines, freight_rate_lines, volumetric weight, tier boundaries & "from" price exclusion (Ca 2 & Ca 3)', () => {
  it('defines quote_cost_lines and freight_rate_lines in schema.sql and migrations with RLS', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    expect(catalog.tables['public.quote_cost_lines']).toBeDefined();
    expect(catalog.tables['public.quote_cost_lines'].rlsEnabled).toBe(true);
    expect(catalog.tables['public.freight_rate_lines']).toBeDefined();
    expect(catalog.tables['public.freight_rate_lines'].rlsEnabled).toBe(true);
  });

  it('Ca nghiệm thu 2: kiện 60 × 50 × 100 cm, chia 6.000, 14.000 đ/kg -> 50 kg, cước 700.000 đ, tổng cọc 70% = 6.790.000 đ; chưa rõ cách cân thì hiện 2 kịch bản kèm câu hỏi', async () => {
    const engine = await import('@/lib/economics-engine');

    const volKg = engine.calculateVolumetricWeightKg({
      lengthCm: 60,
      widthCm: 50,
      heightCm: 100,
      divisor: 6000,
    });
    expect(volKg).toBe(50);

    // Khi đã rõ tính theo cân quy đổi (hoặc chargeable_max với cân thực 40 kg, quy đổi 50 kg):
    const confirmedFreight = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 40,
      dimensionsCm: { lengthCm: 60, widthCm: 50, heightCm: 100 },
      lines: [
        {
          id: 'fr-1',
          carrierName: 'VC Trung-Việt',
          destination: 'Hà Nội',
          tierBasis: 'weight_kg',
          minValue: 10,
          maxValue: 200,
          boundaryRule: 'both_inclusive',
          chargeMethod: 'volumetric_weight',
          volumetricDivisor: 6000,
          unitRate: 14000,
          isFromPrice: false,
          status: 'confirmed',
        },
      ],
    });

    expect(confirmedFreight.status).toBe('matched');
    expect(confirmedFreight.appliedWeightKg).toBe(50);
    expect(confirmedFreight.freightCost).toBe(700000);

    // Kết hợp với hàng 100 × 60.000 đ, cọc 70% phí mua hộ 1,5% -> tổng đã biết = 6.790.000 đ
    const [v70] = engine.evaluateDepositVariants({
      goodsCost: 100 * 60000,
      effectiveQuantity: 100,
      shippingCost: confirmedFreight.freightCost!,
      vatCost: 0,
      maxCashToday: 4500000,
      variants: [
        {
          id: 'v70',
          depositPercent: 70,
          depositBase: 'goods_only',
          buyingAgentFeePercent: 1.5,
          collectAgentFeeUpfront: true,
        },
      ],
    });
    expect(v70.totalKnownCost).toBe(6790000);

    // Khi chưa rõ hãng lấy cân thực hay cân quy đổi (chargeMethod = 'unknown') -> 2 kịch bản kèm câu hỏi, không đoán!
    const ambiguous = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 40,
      dimensionsCm: { lengthCm: 60, widthCm: 50, heightCm: 100 },
      lines: [
        {
          id: 'fr-amb',
          carrierName: 'VC Trung-Việt',
          destination: 'Hà Nội',
          tierBasis: 'weight_kg',
          minValue: 10,
          maxValue: 200,
          boundaryRule: 'both_inclusive',
          chargeMethod: 'unknown',
          volumetricDivisor: 6000,
          unitRate: 14000,
          isFromPrice: false,
          status: 'confirmed',
        },
      ],
    });

    expect(ambiguous.status).toBe('ambiguous_weight_basis');
    expect(ambiguous.freightCost).toBeNull();
    expect(ambiguous.scenarios).toEqual({
      actualWeight: { weightKg: 40, freightCost: 560000 },
      volumetricWeight: { weightKg: 50, freightCost: 700000 },
    });
    expect(ambiguous.question).toBeTruthy();
  });

  it('Ca nghiệm thu 3: bậc 50–150 kg, 8.000 đ/kg Hà Nội & 10.000 đ/kg TP.HCM; 120 kg -> 960.000 & 1.200.000; 40 kg -> "Ngoài bậc đã chào"; 150 kg thiếu quy tắc biên -> yêu cầu xác nhận; giá "từ" không vào tổng', async () => {
    const engine = await import('@/lib/economics-engine');

    const rateTable = [
      {
        id: 'hn-tier',
        carrierName: 'Hãng A',
        destination: 'Hà Nội',
        tierBasis: 'weight_kg' as const,
        minValue: 50,
        maxValue: 150,
        boundaryRule: 'unspecified' as const,
        chargeMethod: 'actual_weight' as const,
        volumetricDivisor: null,
        unitRate: 8000,
        isFromPrice: false,
        status: 'confirmed' as const,
      },
      {
        id: 'hcm-tier',
        carrierName: 'Hãng A',
        destination: 'TP.HCM',
        tierBasis: 'weight_kg' as const,
        minValue: 50,
        maxValue: 150,
        boundaryRule: 'unspecified' as const,
        chargeMethod: 'actual_weight' as const,
        volumetricDivisor: null,
        unitRate: 10000,
        isFromPrice: false,
        status: 'confirmed' as const,
      },
    ];

    // 120 kg về Hà Nội -> 960.000 đ
    const hn120 = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 120,
      lines: rateTable,
    });
    expect(hn120.status).toBe('matched');
    expect(hn120.freightCost).toBe(960000);

    // 120 kg về TP.HCM -> 1.200.000 đ
    const hcm120 = engine.evaluateFreightRateLines({
      destination: 'TP.HCM',
      actualWeightKg: 120,
      lines: rateTable,
    });
    expect(hcm120.status).toBe('matched');
    expect(hcm120.freightCost).toBe(1200000);

    // 40 kg -> Ngoài bậc đã chào
    const hn40 = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 40,
      lines: rateTable,
    });
    expect(hn40.status).toBe('out_of_tier');
    expect(hn40.message).toContain('Ngoài bậc đã chào');
    expect(hn40.freightCost).toBeNull();

    // Đúng 150 kg mà thiếu quy tắc điểm biên -> yêu cầu xác nhận
    const hn150 = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 150,
      lines: rateTable,
    });
    expect(hn150.status).toBe('boundary_confirmation_required');
    expect(hn150.freightCost).toBeNull();
    expect(hn150.question).toBeTruthy();

    // Cước "từ" không vào tổng
    const fromPriceRes = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 100,
      lines: [{ ...rateTable[0], isFromPrice: true }],
    });
    expect(fromPriceRes.status).toBe('from_price_excluded');
    expect(fromPriceRes.freightCost).toBeNull();
  });
});
