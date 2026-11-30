import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.4 — Documents ledger, 4 statuses, required_before_deposit & finalize lock', () => {
  it('defines public.documents table in schema.sql and migrations with 4 statuses, required_before_deposit, reviewer metadata & RLS', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    const tbl = catalog.tables['public.documents'];
    expect(tbl).toBeDefined();
    expect(tbl.rlsEnabled).toBe(true);
    expect(tbl.columns['batch_id']).toBeDefined();
    expect(tbl.columns['quote_id']).toBeDefined();
    expect(tbl.columns['counterparty_name']).toBeDefined();
    expect(tbl.columns['item_or_parcel_code']).toBeDefined();
    expect(tbl.columns['doc_date']).toBeDefined();
    expect(tbl.columns['proven_clause']).toBeDefined();
    expect(tbl.columns['status']).toBeDefined();
    expect(tbl.columns['required_before_deposit']).toBeDefined();
    expect(tbl.columns['reviewed_by']).toBeDefined();
    expect(tbl.columns['reviewed_at']).toBeDefined();
    expect(tbl.columns['source_ref']).toBeDefined();

    expect(schemaSql).toContain("'not_received'");
    expect(schemaSql).toContain("'received_pending_reconcile'");
    expect(schemaSql).toContain("'reconciled'");
    expect(schemaSql).toContain("'needs_more'");
  });

  it('blocks finalize and holds quotes in pending_confirmation whenever any required_before_deposit document is not reconciled', async () => {
    const engine = await import('@/lib/economics-engine');

    const docs = [
      {
        id: 'doc-1',
        title: 'Hợp đồng khung gia công',
        status: 'received_pending_reconcile' as const,
        requiredBeforeDeposit: true,
        quoteId: null,
      },
      {
        id: 'doc-2',
        title: 'Phiếu báo kiểm định tùy chọn',
        status: 'not_received' as const,
        requiredBeforeDeposit: false,
        quoteId: null,
      },
    ];

    const blocked = engine.evaluateFinalizeReadiness({
      documents: docs,
      quoteId: 'q1',
    });

    expect(blocked.canFinalize).toBe(false);
    expect(blocked.blockingDocuments).toHaveLength(1);
    expect(blocked.blockingDocuments[0].id).toBe('doc-1');
    expect(blocked.blockReason).toContain('Chưa đối chiếu xong');

    const evaluated = engine.evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 100,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: 250000,
        platformFeePercent: 10,
        maxDepositBudget: 10000000,
        requiredDeliveryDate: null,
        weights: { cost: 50, deposit: 30, speed: 20 },
        documents: docs,
      },
      [
        {
          id: 'q1',
          supplierName: 'Xưởng Đạt Đủ Thông Số',
          unitPrice: 100000,
          currency: 'VND',
          quotedUnit: 'cái',
          moq: 50,
          priceTiers: [],
          shippingFee: 200000,
          shippingStatus: 'confirmed',
          vatPercent: 0,
          vatStatus: 'included',
          depositPercent: 50,
          depositBase: 'goods_only',
          estimatedDeliveryDate: '2026-12-01',
          leadTimeDays: 10,
          deliveryStatus: 'confirmed',
          commercialRiskFlags: [],
          isReviewedByUser: true,
        },
      ]
    );

    expect(evaluated[0].confirmationState).toBe('pending_confirmation');
    expect(
      evaluated[0].missingItems.some((m) => m.includes('Hợp đồng khung gia công'))
    ).toBe(true);

    // Sau khi đổi chứng từ bắt buộc sang 'reconciled' -> mở chốt
    const unblockedDocs = docs.map((d) =>
      d.id === 'doc-1' ? { ...d, status: 'reconciled' as const } : d
    );
    const unblocked = engine.evaluateFinalizeReadiness({
      documents: unblockedDocs,
      quoteId: 'q1',
    });
    expect(unblocked.canFinalize).toBe(true);
    expect(unblocked.blockingDocuments).toHaveLength(0);

    const evaluatedAfter = engine.evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 100,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: 250000,
        platformFeePercent: 10,
        maxDepositBudget: 10000000,
        requiredDeliveryDate: null,
        weights: { cost: 50, deposit: 30, speed: 20 },
        documents: unblockedDocs,
      },
      [
        {
          id: 'q1',
          supplierName: 'Xưởng Đạt Đủ Thông Số',
          unitPrice: 100000,
          currency: 'VND',
          quotedUnit: 'cái',
          moq: 50,
          priceTiers: [],
          shippingFee: 200000,
          shippingStatus: 'confirmed',
          vatPercent: 0,
          vatStatus: 'included',
          depositPercent: 50,
          depositBase: 'goods_only',
          estimatedDeliveryDate: '2026-12-01',
          leadTimeDays: 10,
          deliveryStatus: 'confirmed',
          commercialRiskFlags: [],
          isReviewedByUser: true,
        },
      ]
    );
    expect(evaluatedAfter[0].confirmationState).toBe('confirmed');
  });

  it('wires BatchDocumentsPanel and finalize lock into ComparisonMatrix and batch detail page', () => {
    const matrix = fs.readFileSync(path.join(root, 'src/components/batches/ComparisonMatrix.tsx'), 'utf8');
    const page = fs.readFileSync(path.join(root, 'src/app/(workspace)/batches/[id]/page.tsx'), 'utf8');
    const panel = fs.readFileSync(path.join(root, 'src/components/batches/BatchDocumentsPanel.tsx'), 'utf8');

    expect(matrix).toContain('evaluateFinalizeReadiness');
    expect(page).toContain('BatchDocumentsPanel');
    expect(page).toContain("from('documents')");
    expect(page).toContain('evaluateFinalizeReadiness');
    expect(panel).toContain('required_before_deposit');
    expect(panel).toContain('received_pending_reconcile');
  });
});
