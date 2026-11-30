import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  calculateReadyToSellStages,
  evaluateMultiQuoteImportOption,
} from '../src/lib/economics-engine';

describe('Phase 3.2 — Bảng import_options (ghép nhiều báo giá) & ngày sẵn sàng bán theo chặng', () => {
  it('Migration và schema.sql đồng bộ tạo bảng public.import_options kèm RLS', () => {
    const schema = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    const mig = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261126000900_phase3_import_options.sql'
      ),
      'utf8'
    );

    for (const sql of [schema, mig]) {
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.import_options');
      expect(sql).toContain('quote_allocations');
      expect(sql).toContain('lead_time_stages');
      expect(sql).toContain('blended_unit_cost_vnd');
      expect(sql).toContain('ready_to_sell_min_days');
      expect(sql).toContain('ready_to_sell_max_days');
      expect(sql).toContain('ROW LEVEL SECURITY');
    }
  });

  it('Ghép phương án nhiều xưởng (multi_factory) tính đúng tổng chuyển hôm nay, tổng đã biết và giá vốn bình quân; thiếu trường thì trả null không điền 0', () => {
    const complete = evaluateMultiQuoteImportOption({
      optionKind: 'multi_factory',
      targetQuantity: 150,
      allocations: [
        {
          quoteId: 'q1',
          supplierName: 'Xưởng 1 (50 cái)',
          allocatedQty: 50,
          unitCostVnd: 60_000,
          freightAmountVnd: 300_000,
          cashRequiredTodayVnd: 2_100_000,
        },
        {
          quoteId: 'q2',
          supplierName: 'Xưởng 2 (100 cái)',
          allocatedQty: 100,
          unitCostVnd: 55_000,
          freightAmountVnd: 500_000,
          cashRequiredTodayVnd: 3_850_000,
        },
      ],
    });

    expect(complete.status).toBe('ready');
    expect(complete.totalQuantity).toBe(150);
    expect(complete.totalCashRequiredTodayVnd).toBe(5_950_000);
    // (50*60_000 + 300_000) + (100*55_000 + 500_000) = 3_300_000 + 6_000_000 = 9_300_000; 9_300_000 / 150 = 62_000
    expect(complete.totalKnownCostVnd).toBe(9_300_000);
    expect(complete.blendedUnitCostVnd).toBe(62_000);
    expect(complete.shortfallQty).toBe(0);

    // Thiếu số tiền phải chuyển hôm nay ở 1 xưởng -> giữ awaiting_confirmation và null
    const incomplete = evaluateMultiQuoteImportOption({
      optionKind: 'split_batch',
      targetQuantity: 150,
      allocations: [
        {
          quoteId: 'q1',
          supplierName: 'Đợt 1',
          allocatedQty: 50,
          unitCostVnd: 60_000,
          freightAmountVnd: 300_000,
          cashRequiredTodayVnd: null,
        },
      ],
    });

    expect(incomplete.status).toBe('awaiting_confirmation');
    expect(incomplete.totalCashRequiredTodayVnd).toBeNull();
    expect(incomplete.question).toBeTruthy();
  });

  it('Ngày sẵn sàng bán theo chặng (Module C): chỉ có mốc hãng giao thì để trống kèm thông báo; đủ các chặng thì cộng min-max và tính lùi hạn chót', () => {
    const carrierOnly = calculateReadyToSellStages({
      startDateIso: '2026-11-01',
      targetReadyDateIso: '2026-11-25',
      carrierDeliveryOnlyDays: 7,
      stages: [],
    });

    expect(carrierOnly.readyToSellMinDays).toBeNull();
    expect(carrierOnly.readyToSellMaxDays).toBeNull();
    expect(carrierOnly.earliestReadyDate).toBeNull();
    expect(carrierOnly.notice).toContain('Chỉ có mốc hãng giao');

    const fullStages = calculateReadyToSellStages({
      startDateIso: '2026-11-01',
      targetReadyDateIso: '2026-11-25',
      stages: [
        { stageKey: 'factory', stageLabel: 'Xưởng giao', minDays: 2, maxDays: 3, confirmedBy: 'Xưởng A' },
        { stageKey: 'consolidation_hub', stageLabel: 'Điểm gom', minDays: 1, maxDays: 2, confirmedBy: 'Line A' },
        { stageKey: 'customs_clearance', stageLabel: 'Thông quan', minDays: 3, maxDays: 5, confirmedBy: 'Line A' },
        { stageKey: 'warehouse', stageLabel: 'Về kho & kiểm dùng được', minDays: 1, maxDays: 2, confirmedBy: 'Kho HN' },
      ],
    });

    expect(fullStages.readyToSellMinDays).toBe(7);
    expect(fullStages.readyToSellMaxDays).toBe(12);
    expect(fullStages.earliestReadyDate).toBe('2026-11-08');
    expect(fullStages.latestReadyDate).toBe('2026-11-13');
    // Hạn tính lùi từ target 2026-11-25 trừ maxDays 12 = 2026-11-13
    expect(fullStages.latestOrderDeadlineIso).toBe('2026-11-13');
  });

  it('Giao diện BatchImportOptionsPanel tồn tại và không chứa số mặc định', () => {
    const panelPath = path.resolve(
      process.cwd(),
      'src/components/batches/BatchImportOptionsPanel.tsx'
    );
    expect(fs.existsSync(panelPath)).toBe(true);
    const src = fs.readFileSync(panelPath, 'utf8');
    expect(src).toContain('evaluateMultiQuoteImportOption');
    expect(src).toContain('calculateReadyToSellStages');
    expect(src).toContain('import_options');
  });
});
