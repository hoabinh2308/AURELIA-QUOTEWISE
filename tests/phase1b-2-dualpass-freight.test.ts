import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.2 — Dual-pass freight table extraction, cell diffing, tier continuity validation & draft isolation (Ca 15)', () => {
  it('defines two independent freight extraction prompts with distinct versions and instructions', async () => {
    const prompts = await import('@/lib/ai/prompts');
    const p1 = (prompts as Record<string, unknown>).FREIGHT_RATE_PASS1_PROMPT as {
      version: string;
      taskType: string;
      docType: string;
      systemInstruction: string;
    };
    const p2 = (prompts as Record<string, unknown>).FREIGHT_RATE_PASS2_PROMPT as {
      version: string;
      taskType: string;
      docType: string;
      systemInstruction: string;
    };

    expect(p1).toBeDefined();
    expect(p2).toBeDefined();
    expect(p1.version).not.toBe(p2.version);
    expect(p1.systemInstruction).not.toBe(p2.systemInstruction);
    expect(p1.docType).toBe('freight_rate');
    expect(p2.docType).toBe('freight_rate');
  });

  it('compares pass 1 and pass 2 cell-by-cell and highlights all differing cells without auto-choosing', async () => {
    const validator = await import('@/lib/ai/freight-validator');

    const pass1 = {
      carrier_name: 'Hãng Vận Chuyển A',
      source_language: 'vi',
      translated_text: null,
      lines: [
        {
          destination: 'Hà Nội',
          tier_basis: 'weight_kg' as const,
          min_value: 50,
          max_value: 150,
          boundary_rule: 'min_inclusive_max_exclusive' as const,
          charge_method: 'actual_weight' as const,
          volumetric_divisor: null,
          unit_rate: 8000,
          currency: 'VND',
          is_from_price: false,
          source_ref: 'Trang 1, dòng 2',
          certainty: 'direct' as const,
        },
        {
          destination: 'TP.HCM',
          tier_basis: 'weight_kg' as const,
          min_value: 50,
          max_value: 150,
          boundary_rule: 'unspecified' as const,
          charge_method: 'chargeable_max' as const,
          volumetric_divisor: 6000,
          unit_rate: 10000,
          currency: 'VND',
          is_from_price: false,
          source_ref: 'Trang 1, dòng 3',
          certainty: 'direct' as const,
        },
      ],
      ai_ambiguities: [],
      commercial_risk_flags: [],
    };

    const pass2 = {
      ...pass1,
      lines: [
        {
          ...pass1.lines[0],
          unit_rate: 8500, // Lượt 2 đọc khác đơn giá!
        },
        {
          ...pass1.lines[1],
          volumetric_divisor: 5000, // Lượt 2 đọc khác hệ số chia!
        },
      ],
    };

    const diffResult = validator.compareFreightRatePasses(pass1, pass2);

    expect(diffResult.hasDifferences).toBe(true);
    expect(diffResult.diffs).toHaveLength(2);
    expect(diffResult.diffs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rowIndex: 0,
          field: 'unit_rate',
          pass1Value: 8000,
          pass2Value: 8500,
        }),
        expect.objectContaining({
          rowIndex: 1,
          field: 'volumetric_divisor',
          pass1Value: 6000,
          pass2Value: 5000,
        }),
      ])
    );

    // Các dòng trích xuất mặc định phải ở trạng thái draft và đánh dấu ô cần người dùng chọn
    expect(diffResult.draftRows).toHaveLength(2);
    expect(diffResult.draftRows[0].defaultStatus).toBe('draft');
    expect(diffResult.draftRows[0].differingFields).toContain('unit_rate');
    expect(diffResult.draftRows[1].differingFields).toContain('volumetric_divisor');
  });

  it('Ca nghiệm thu 15: validates freight tier continuity — detects overlapping tiers, gaps, reversed bounds and invalid values without auto-fixing', async () => {
    const validator = await import('@/lib/ai/freight-validator');

    // Ca 15: Bậc 50–100 và 80–150 chồng lấn -> báo lỗi chồng bậc
    const overlapCheck = validator.validateFreightRateTiers([
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 50,
        max_value: 100,
        unit_rate: 9000,
      },
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 80,
        max_value: 150,
        unit_rate: 8500,
      },
    ]);
    expect(overlapCheck.valid).toBe(false);
    expect(overlapCheck.issues.some((i) => i.code === 'overlapping_tiers')).toBe(true);

    // Khoảng trống (gap): 0–50 và 70–150 thiếu đoạn 50–70
    const gapCheck = validator.validateFreightRateTiers([
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 0,
        max_value: 50,
        unit_rate: 12000,
      },
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 70,
        max_value: 150,
        unit_rate: 10000,
      },
    ]);
    expect(gapCheck.valid).toBe(false);
    expect(gapCheck.issues.some((i) => i.code === 'tier_gap')).toBe(true);

    // Nghịch đảo cận / giá âm
    const badBounds = validator.validateFreightRateTiers([
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 100,
        max_value: 50,
        unit_rate: -500,
      },
    ]);
    expect(badBounds.valid).toBe(false);
    expect(badBounds.issues.some((i) => i.code === 'invalid_bounds')).toBe(true);
    expect(badBounds.issues.some((i) => i.code === 'negative_or_invalid_rate')).toBe(true);

    // Bảng bậc liên tục hợp lệ: 0–50, 50–150, 150–null kèm quy tắc điểm biên rõ ràng
    const clean = validator.validateFreightRateTiers([
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 0,
        max_value: 50,
        boundary_rule: 'min_inclusive_max_exclusive',
        unit_rate: 12000,
      },
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 50,
        max_value: 150,
        boundary_rule: 'min_inclusive_max_exclusive',
        unit_rate: 10000,
      },
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 150,
        max_value: null,
        boundary_rule: 'min_inclusive_max_exclusive',
        unit_rate: 8500,
      },
    ]);
    expect(clean.valid).toBe(true);
    expect(clean.issues).toHaveLength(0);

    // Liên tục nhưng thiếu boundary_rule -> cảnh báo điểm biên (warning)
    const cleanMissingBoundary = validator.validateFreightRateTiers([
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 0,
        max_value: 50,
        unit_rate: 12000,
      },
      {
        carrier_name: 'Hãng X',
        destination: 'Hà Nội',
        tier_basis: 'weight_kg',
        min_value: 50,
        max_value: 150,
        unit_rate: 10000,
      },
    ]);
    expect(cleanMissingBoundary.valid).toBe(true);
    expect(cleanMissingBoundary.issues.some((i) => i.code === 'unspecified_boundary_at_adjacent_tiers')).toBe(true);
  });

  it('excludes draft freight_rate_lines from economics-engine calculations until user confirms them', async () => {
    const engine = await import('@/lib/economics-engine');

    const draftOnly = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 100,
      lines: [
        {
          id: 'fr-draft-1',
          carrierName: 'VC Nháp',
          destination: 'Hà Nội',
          tierBasis: 'weight_kg',
          minValue: 50,
          maxValue: 150,
          boundaryRule: 'both_inclusive',
          chargeMethod: 'actual_weight',
          volumetricDivisor: null,
          unitRate: 8000,
          isFromPrice: false,
          status: 'draft',
        },
      ],
    });

    expect(draftOnly.status).toBe('no_rates');
    expect(draftOnly.freightCost).toBeNull();
    expect(draftOnly.message).toContain('nháp');

    const confirmedNow = engine.evaluateFreightRateLines({
      destination: 'Hà Nội',
      actualWeightKg: 100,
      lines: [
        {
          id: 'fr-draft-1',
          carrierName: 'VC Đã Xác Nhận',
          destination: 'Hà Nội',
          tierBasis: 'weight_kg',
          minValue: 50,
          maxValue: 150,
          boundaryRule: 'both_inclusive',
          chargeMethod: 'actual_weight',
          volumetricDivisor: null,
          unitRate: 8000,
          isFromPrice: false,
          status: 'confirmed',
        },
      ],
    });

    expect(confirmedNow.status).toBe('matched');
    expect(confirmedNow.freightCost).toBe(800000);
  });

  it('wires dual-pass extraction in API route and draft/diff/tier warnings in UI panels', () => {
    const apiRoute = fs.readFileSync(path.join(root, 'src/app/api/extract-quote/route.ts'), 'utf8');
    const panel = fs.readFileSync(path.join(root, 'src/components/batches/BatchFreightRatesPanel.tsx'), 'utf8');
    const drawer = fs.readFileSync(path.join(root, 'src/components/quotes/QuoteExtractionDrawer.tsx'), 'utf8');

    expect(apiRoute).toContain('FREIGHT_RATE_PASS1_PROMPT');
    expect(apiRoute).toContain('FREIGHT_RATE_PASS2_PROMPT');
    expect(apiRoute).toContain('compareFreightRatePasses');
    expect(apiRoute).toContain('validateFreightRateTiers');

    expect(panel).toContain('validateFreightRateTiers');
    expect(panel).toContain("status === 'draft'");
    expect(panel).toContain('Xác nhận');

    expect(drawer).toContain('freightDualPass');
  });
});
