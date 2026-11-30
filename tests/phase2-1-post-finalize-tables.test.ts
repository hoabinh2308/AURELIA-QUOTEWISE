import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 2.1 — Post-finalize tables (payments, shipments, shipment_events, receipts, receipt_adjustments, incidents)', () => {
  it('defines all 6 post-finalize tables with RLS, dedup lock indexes, 3-column compensation & zero bank account storage', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    for (const tableName of [
      'public.payments',
      'public.shipments',
      'public.shipment_events',
      'public.receipts',
      'public.receipt_adjustments',
      'public.incidents',
    ]) {
      const tbl = catalog.tables[tableName];
      expect(tbl, `${tableName} missing`).toBeDefined();
      expect(tbl.rlsEnabled).toBe(true);
    }

    // payments: payee_name không lưu số tài khoản, giữ phạm vi thuế & phí
    const pay = catalog.tables['public.payments'];
    expect(pay.columns['payable_amount']).toBeDefined();
    expect(pay.columns['paid_amount']).toBeDefined();
    expect(pay.columns['remaining_amount']).toBeDefined();
    expect(pay.columns['payee_name']).toBeDefined();
    expect(pay.columns['tax_and_fee_scope']).toBeDefined();
    expect(pay.columns['tax_and_fee_included_amount']).toBeDefined();
    expect(pay.columns['due_date']).toBeDefined();
    expect(pay.columns['bank_account_number']).toBeUndefined();

    // shipment_events: có khóa chống ghi trùng duy nhất
    expect(catalog.indexes['idx_shipment_events_dedup']?.unique).toBe(true);
    expect(catalog.indexes['idx_receipts_dedup']?.unique).toBe(true);

    // receipts & adjustments
    const rec = catalog.tables['public.receipts'];
    expect(rec.columns['expected_qty']).toBeDefined();
    expect(rec.columns['received_qty']).toBeDefined();
    expect(rec.columns['missing_qty']).toBeDefined();
    expect(rec.columns['damaged_qty']).toBeDefined();
    expect(rec.columns['usable_qty']).toBeDefined();
    expect(rec.columns['confirmed_by_user']).toBeDefined();

    const adj = catalog.tables['public.receipt_adjustments'];
    expect(adj.columns['previous_usable_qty']).toBeDefined();
    expect(adj.columns['new_usable_qty']).toBeDefined();
    expect(adj.columns['reason']).toBeDefined();

    // incidents: tách riêng 3 số bồi thường (đề nghị / chấp nhận / đã nhận)
    const inc = catalog.tables['public.incidents'];
    expect(inc.columns['carrier_offered_amount']).toBeDefined();
    expect(inc.columns['shop_accepted_amount']).toBeDefined();
    expect(inc.columns['received_compensation_amount']).toBeDefined();
    expect(inc.columns['payout_proof_ref']).toBeDefined();
    expect(inc.columns['evidence_file_path']).toBeDefined();
    expect(inc.columns['evidence_video_url']).toBeDefined();
  });

  it('exports strict TypeScript records in src/types/database.ts matching the Phase 2.1 schema', async () => {
    const dbSrc = fs.readFileSync(path.join(root, 'src/types/database.ts'), 'utf8');
    for (const typeName of [
      'PaymentRecord',
      'ShipmentRecord',
      'ShipmentEventRecord',
      'WarehouseReceiptRecord',
      'ReceiptAdjustmentRecord',
      'IncidentRecord',
    ]) {
      expect(dbSrc).toContain(`export interface ${typeName}`);
    }
  });
});
