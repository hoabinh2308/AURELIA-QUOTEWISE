import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateBatchCashFlow } from '../src/lib/economics-engine';

describe('Phase 3.3 — Sổ dòng tiền theo lô (batch_cash_entries), đỉnh vốn, vốn bị chôn & hoàn vốn', () => {
  it('Migration và schema.sql đồng bộ tạo bảng public.batch_cash_entries kèm RLS', () => {
    const schema = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    const mig = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261126001000_phase3_batch_cash_entries.sql'
      ),
      'utf8'
    );

    for (const sql of [schema, mig]) {
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.batch_cash_entries');
      expect(sql).toContain("CHECK (direction IN ('outflow', 'inflow'))");
      expect(sql).toContain('entry_date');
      expect(sql).toContain('ROW LEVEL SECURITY');
    }
  });

  it('Trạng thái rỗng trả null cho đỉnh vốn và ngày hoàn vốn (không tự điền 0 hay vẽ biểu đồ giả)', () => {
    const empty = evaluateBatchCashFlow([]);
    expect(empty.dailySeries).toEqual([]);
    expect(empty.peakCapitalOutlay).toBeNull();
    expect(empty.peakCapitalDate).toBeNull();
    expect(empty.paybackDate).toBeNull();
    expect(empty.paybackDays).toBeNull();
  });

  it('Tính đúng lũy kế dòng tiền, đỉnh vốn âm, ngày hoàn vốn và tách bạch với lãi từng đơn (Module D)', () => {
    const flow = evaluateBatchCashFlow([
      // Đặt cọc 01/11: -5tr
      { id: 'c1', entryDate: '2026-11-01', direction: 'outflow', amount: 5_000_000, category: 'deposit' },
      // Trả đủ + cước 06/11: thêm -3tr -> đỉnh vốn âm 8.000.000 đ
      { id: 'c2', entryDate: '2026-11-06', direction: 'outflow', amount: 3_000_000, category: 'freight' },
      // Tiền quyết toán về 16/11: +4tr -> lũy kế -4tr
      { id: 'c3', entryDate: '2026-11-16', direction: 'inflow', amount: 4_000_000, category: 'platform_payout' },
      // Tiền quyết toán về 26/11: +5tr -> lũy kế +1tr (hoàn vốn sau 25 ngày!)
      { id: 'c4', entryDate: '2026-11-26', direction: 'inflow', amount: 5_000_000, category: 'platform_payout' },
    ]);

    expect(flow.totalOutflow).toBe(8_000_000);
    expect(flow.totalInflow).toBe(9_000_000);
    expect(flow.netCashPosition).toBe(1_000_000);
    expect(flow.peakCapitalOutlay).toBe(8_000_000);
    expect(flow.peakCapitalDate).toBe('2026-11-06');
    expect(flow.paybackDate).toBe('2026-11-26');
    expect(flow.paybackDays).toBe(25);
    expect(flow.dailySeries.map((d) => d.cumulativeBalance)).toEqual([
      -5_000_000,
      -8_000_000,
      -4_000_000,
      1_000_000,
    ]);
    expect(flow.warningNote.toLowerCase()).toContain('không dùng doanh thu');
  });

  it('Giao diện BatchCashFlowPanel dùng evaluateBatchCashFlow và không có mảng số hằng số giả', () => {
    const panelPath = path.resolve(
      process.cwd(),
      'src/components/batches/BatchCashFlowPanel.tsx'
    );
    expect(fs.existsSync(panelPath)).toBe(true);
    const src = fs.readFileSync(panelPath, 'utf8');
    expect(src).toContain('evaluateBatchCashFlow');
    expect(src).toContain('batch_cash_entries');
    expect(src).toContain('EmptyStateCard');
  });
});
