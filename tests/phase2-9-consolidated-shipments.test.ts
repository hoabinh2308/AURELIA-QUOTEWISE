import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { allocateConsolidatedFreight } from '../src/lib/economics-engine';

describe('Phase 2.9 — Chuyến hàng gom nhiều xưởng & phân bổ cước chung (không mặc định)', () => {
  it('Migration và schema.sql đồng bộ cho consolidated_shipments và consolidated_shipment_items, allocation_method mặc định NULL', () => {
    const schema = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    const mig = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261126000700_phase2_consolidated_shipments.sql'
      ),
      'utf8'
    );

    for (const sql of [schema, mig]) {
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.consolidated_shipments');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.consolidated_shipment_items');
      expect(sql).toContain("'by_weight', 'by_value', 'by_package'");
      expect(sql).toContain('allocation_method TEXT NULL');
      expect(sql).toContain('allocated_freight_amount');
      expect(sql).toContain('ROW LEVEL SECURITY');
    }
  });

  it('Không đặt mặc định cách phân bổ: thiếu allocationMethod hoặc thiếu số đo của xưởng thành viên thì trả ok=false kèm câu hỏi', () => {
    const noMethod = allocateConsolidatedFreight({
      totalSharedFreightAmount: 3_000_000,
      allocationMethod: null,
      items: [
        { itemId: 'i1', label: 'Xưởng A', weightKg: 40, goodsValue: 10_000_000, packageCount: 2 },
        { itemId: 'i2', label: 'Xưởng B', weightKg: 60, goodsValue: 20_000_000, packageCount: 3 },
      ],
    });

    expect(noMethod.ok).toBe(false);
    expect(noMethod.allocations).toEqual([]);
    expect(noMethod.question).toBeTruthy();

    // Chọn by_weight nhưng Xưởng B thiếu cân nặng -> không tự chia đều, báo hỏi rõ
    const missingWeight = allocateConsolidatedFreight({
      totalSharedFreightAmount: 3_000_000,
      allocationMethod: 'by_weight',
      items: [
        { itemId: 'i1', label: 'Xưởng A', weightKg: 40, goodsValue: 10_000_000, packageCount: 2 },
        { itemId: 'i2', label: 'Xưởng B', weightKg: null, goodsValue: 20_000_000, packageCount: 3 },
      ],
    });

    expect(missingWeight.ok).toBe(false);
    expect(missingWeight.missingItemIds).toContain('i2');
    expect(missingWeight.question).toBeTruthy();
  });

  it('Phân bổ đúng theo cân nặng, theo giá trị và theo kiện sao cho tổng các phần khớp tuyệt đối tổng cước chung', () => {
    const baseItems = [
      { itemId: 'x1', label: 'Xưởng 1', weightKg: 30, goodsValue: 10_000_000, packageCount: 1 },
      { itemId: 'x2', label: 'Xưởng 2', weightKg: 70, goodsValue: 30_000_000, packageCount: 3 },
    ];

    const byWeight = allocateConsolidatedFreight({
      totalSharedFreightAmount: 2_000_000,
      allocationMethod: 'by_weight',
      items: baseItems,
    });
    expect(byWeight.ok).toBe(true);
    expect(byWeight.allocations.map((a) => a.allocatedFreightAmount)).toEqual([600_000, 1_400_000]);

    const byValue = allocateConsolidatedFreight({
      totalSharedFreightAmount: 2_000_000,
      allocationMethod: 'by_value',
      items: baseItems,
    });
    expect(byValue.ok).toBe(true);
    expect(byValue.allocations.map((a) => a.allocatedFreightAmount)).toEqual([500_000, 1_500_000]);

    // Chia lẻ (1_000_000 chia 3 kiện: 1 kiện vs 2 kiện -> 333.333 + 666.667 = 1.000.000)
    const byPkg = allocateConsolidatedFreight({
      totalSharedFreightAmount: 1_000_000,
      allocationMethod: 'by_package',
      items: [
        { itemId: 'p1', label: 'Xưởng 1', weightKg: null, goodsValue: null, packageCount: 1 },
        { itemId: 'p2', label: 'Xưởng 2', weightKg: null, goodsValue: null, packageCount: 2 },
      ],
    });
    expect(byPkg.ok).toBe(true);
    const totalAlloc = byPkg.allocations.reduce((s, a) => s + a.allocatedFreightAmount, 0);
    expect(totalAlloc).toBe(1_000_000);
    expect(byPkg.allocations[0].allocatedFreightAmount).toBe(333_333);
    expect(byPkg.allocations[1].allocatedFreightAmount).toBe(666_667);
  });

  it('Giao diện ConsolidatedShipmentsPanel để trống phương thức phân bổ mặc định và kết nối với Đợt nhập', () => {
    const panelPath = path.resolve(
      process.cwd(),
      'src/components/batches/ConsolidatedShipmentsPanel.tsx'
    );
    expect(fs.existsSync(panelPath)).toBe(true);
    const src = fs.readFileSync(panelPath, 'utf8');
    expect(src).toContain('allocateConsolidatedFreight');
    expect(src).toContain("useState<'' | ConsolidatedAllocationMethod>('')");
    expect(src).toContain('consolidated_shipments');
  });
});
