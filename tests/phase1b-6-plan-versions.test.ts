import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.6 — Immutable plan_versions freeze on finalize, preserved reopen & v1 vs v2 comparison', () => {
  it('defines immutable public.plan_versions in schema.sql and migrations (SELECT + INSERT only, update/delete trigger blocked)', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    const tbl = catalog.tables['public.plan_versions'];
    expect(tbl).toBeDefined();
    expect(tbl.rlsEnabled).toBe(true);
    expect(tbl.columns['batch_id']).toBeDefined();
    expect(tbl.columns['quote_id']).toBeDefined();
    expect(tbl.columns['version_number']).toBeDefined();
    expect(tbl.columns['selection_note']).toBeDefined();
    expect(tbl.columns['snapshot_quote']).toBeDefined();
    expect(tbl.columns['snapshot_assumptions']).toBeDefined();
    expect(tbl.columns['snapshot_evaluation']).toBeDefined();
    expect(tbl.columns['snapshot_raw_message']).toBeDefined();

    // Bất biến: chỉ cho SELECT và INSERT trong RLS, và có trigger chặn UPDATE / DELETE
    const planPolicies = Object.values(catalog.policies).filter(
      (p) => p.table === 'public.plan_versions'
    );
    expect(planPolicies.some((p) => p.command === 'SELECT')).toBe(true);
    expect(planPolicies.some((p) => p.command === 'INSERT')).toBe(true);
    expect(planPolicies.some((p) => p.command === 'UPDATE' || p.command === 'DELETE' || p.command === 'ALL')).toBe(false);

    expect(catalog.triggers['public.plan_versions:trg_plan_versions_immutable']).toBeDefined();
  });

  it('freezes finalized plan_versions v1, keeps reopened finalized terms unchanged after quote mutation, and diffs v1 vs v2 cleanly', async () => {
    const pv = await import('@/lib/plan-versions');

    const batchSnapshot = {
      id: 'batch-1',
      title: 'Đợt áo thun Q4',
      product_name: 'Áo thun 250gsm',
      unit_label: 'cái',
      target_quantity: 100,
      usable_inventory: 0,
      expected_selling_price: 200000,
      platform_fee_percent: 10,
      max_deposit_budget: 4500000,
      contingency_percent: 5,
      default_currency: 'VND',
      selection_note: 'Chốt xưởng A vì giao nhanh đúng hẹn',
    };

    const liveQuoteAtFinalize = {
      id: 'q1',
      supplier_name: 'Xưởng A',
      unit_price: 60000,
      currency: 'VND',
      fx_rate: null,
      moq: 100,
      shipping_fee: 520000,
      vat_percent: 0,
      deposit_percent: 70,
      deposit_base: 'goods_only' as const,
      price_basis: 'delivered_shop' as const,
      estimated_delivery_date: '2026-12-05',
      raw_source_text: 'Báo giá 60k/cái, cọc 70%, SĐT 0912345678',
    };

    const evalAtFinalize = {
      quoteId: 'q1',
      cashRequiredToday: 4290000,
      totalKnownCost: 6610000,
      landedCostPerUnit: 66100,
      remainingPayableLater: 2320000,
    };

    // Tạo bản đóng băng v1 lúc chốt
    const v1Draft = pv.buildPlanVersionSnapshot({
      userId: 'u1',
      batch: batchSnapshot,
      quote: liveQuoteAtFinalize,
      evaluation: evalAtFinalize,
      existingVersions: [],
      selectionNote: batchSnapshot.selection_note,
    });

    expect(v1Draft.version_number).toBe(1);
    expect(v1Draft.snapshot_raw_message).not.toContain('0912345678');
    expect((v1Draft.snapshot_quote as { unit_price: number }).unit_price).toBe(60000);
    expect((v1Draft.snapshot_evaluation as { totalKnownCost: number }).totalKnownCost).toBe(6610000);

    // Giả lập bảng supplier_quotes bị sửa sau khi chốt (unit_price đổi thành 68.000 đ)
    const mutatedQuoteLater = {
      ...liveQuoteAtFinalize,
      unit_price: 68000,
    };
    mutatedQuoteLater.unit_price = 68000;

    // Mở lại đợt đã chốt -> bản v1 vẫn giữ nguyên 60.000 đ & tổng 6.610.000 đ!
    const v1Saved = {
      id: 'pv-1',
      created_at: '2026-11-26T07:00:00Z',
      ...v1Draft,
    };
    const resolved = pv.resolveFrozenView([v1Saved], null, mutatedQuoteLater);
    expect(resolved.activeVersion?.version_number).toBe(1);
    expect((resolved.activeVersion?.snapshot_quote as { unit_price: number }).unit_price).toBe(60000);
    expect(resolved.liveQuoteModifiedSinceFreeze).toBe(true);

    // Tạo phiên bản mới v2 sau khi sửa -> so sánh v1 vs v2
    const v2Draft = pv.buildPlanVersionSnapshot({
      userId: 'u1',
      batch: batchSnapshot,
      quote: mutatedQuoteLater,
      evaluation: {
        quoteId: 'q1',
        cashRequiredToday: 4760000,
        totalKnownCost: 7410000,
        landedCostPerUnit: 74100,
        remainingPayableLater: 2650000,
      },
      existingVersions: [v1Saved],
      selectionNote: 'Cập nhật giá nguyên liệu tăng',
    });
    expect(v2Draft.version_number).toBe(2);

    const v2Saved = { id: 'pv-2', created_at: '2026-11-26T08:00:00Z', ...v2Draft };
    const diffs = pv.diffPlanVersions(v1Saved, v2Saved);
    expect(diffs.some((d) => d.field === 'unit_price' && d.oldValue === 60000 && d.newValue === 68000)).toBe(true);
    expect(diffs.some((d) => d.field === 'totalKnownCost' && d.oldValue === 6610000 && d.newValue === 7410000)).toBe(true);
  });

  it('wires plan_versions snapshot freeze & version comparison into batch detail page', () => {
    const page = fs.readFileSync(path.join(root, 'src/app/(workspace)/batches/[id]/page.tsx'), 'utf8');
    expect(page).toContain('plan_versions');
    expect(page).toContain('buildPlanVersionSnapshot');
    expect(page).toContain('resolveFrozenView');
    expect(page).toContain('diffPlanVersions');
  });
});
