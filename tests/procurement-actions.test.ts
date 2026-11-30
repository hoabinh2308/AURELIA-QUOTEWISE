import { describe, expect, it } from 'vitest';

function createFakeSupabase() {
  const calls: Array<{ op: string; target: string; payload?: unknown; filter?: Record<string, unknown> }> = [];
  return {
    calls,
    storage: {
      from(bucket: string) {
        return {
          async remove(paths: string[]) {
            calls.push({ op: 'storage.remove', target: bucket, payload: paths });
            return { data: paths, error: null };
          },
        };
      },
    },
    from(table: string) {
      return {
        update(payload: unknown) {
          return {
            async eq(col: string, val: unknown) {
              calls.push({ op: 'db.update', target: table, payload, filter: { [col]: val } });
              return { data: null, error: null };
            },
          };
        },
        delete() {
          return {
            async eq(col: string, val: unknown) {
              calls.push({ op: 'db.delete', target: table, filter: { [col]: val } });
              return { data: null, error: null };
            },
          };
        },
      };
    },
  };
}

describe('Phase 0.4 — Batch & Quote edit, delete (with quote-sources storage cleanup), unassign to inbox, and PII masking before save', () => {
  it('deletes quote file from quote-sources bucket and clears batch selected_quote_id before deleting quote row', async () => {
    const { deleteQuoteAndSourceFile } = await import('@/lib/procurement-actions');
    const sb = createFakeSupabase();

    const res = await deleteQuoteAndSourceFile(
      sb as never,
      {
        id: 'q-101',
        source_file_path: 'user-1/uuid-baogia.pdf',
      },
      {
        id: 'b-1',
        selected_quote_id: 'q-101',
        status: 'selected',
      }
    );

    expect(res.error).toBeNull();
    expect(sb.calls).toEqual([
      {
        op: 'storage.remove',
        target: 'quote-sources',
        payload: ['user-1/uuid-baogia.pdf'],
      },
      {
        op: 'db.update',
        target: 'procurement_batches',
        payload: { selected_quote_id: null, status: 'open' },
        filter: { id: 'b-1' },
      },
      {
        op: 'db.delete',
        target: 'supplier_quotes',
        filter: { id: 'q-101' },
      },
    ]);
  });

  it('skips storage.remove when quote has no source_file_path', async () => {
    const { deleteQuoteAndSourceFile } = await import('@/lib/procurement-actions');
    const sb = createFakeSupabase();

    const res = await deleteQuoteAndSourceFile(sb as never, {
      id: 'q-102',
      source_file_path: null,
    });

    expect(res.error).toBeNull();
    expect(sb.calls).toEqual([
      {
        op: 'db.delete',
        target: 'supplier_quotes',
        filter: { id: 'q-102' },
      },
    ]);
  });

  it('unassigns quote back to Hộp chờ (batch_id = null) and resets selected batch state if needed', async () => {
    const { unassignQuoteToInbox } = await import('@/lib/procurement-actions');
    const sb = createFakeSupabase();

    const res = await unassignQuoteToInbox(
      sb as never,
      { id: 'q-201' },
      { id: 'b-9', selected_quote_id: 'q-201', status: 'selected' }
    );

    expect(res.error).toBeNull();
    expect(sb.calls).toEqual([
      {
        op: 'db.update',
        target: 'supplier_quotes',
        payload: { batch_id: null },
        filter: { id: 'q-201' },
      },
      {
        op: 'db.update',
        target: 'procurement_batches',
        payload: { selected_quote_id: null, status: 'open' },
        filter: { id: 'b-9' },
      },
    ]);
  });

  it('updates and deletes procurement batches cleanly', async () => {
    const { updateBatchMetadata, deleteBatchRecord } = await import('@/lib/procurement-actions');
    const sb = createFakeSupabase();

    const upd = await updateBatchMetadata(sb as never, 'b-5', {
      title: '  Đợt thu đông  ',
      product_name: '  Áo khoác nỉ  ',
      unit_label: '  chiếc ',
      procurement_mode: 'regular_restock',
      target_quantity: 300,
      status: 'negotiating',
    });
    expect(upd.error).toBeNull();

    const del = await deleteBatchRecord(sb as never, 'b-5');
    expect(del.error).toBeNull();

    expect(sb.calls).toEqual([
      {
        op: 'db.update',
        target: 'procurement_batches',
        payload: {
          title: 'Đợt thu đông',
          product_name: 'Áo khoác nỉ',
          unit_label: 'chiếc',
          procurement_mode: 'regular_restock',
          target_quantity: 300,
          status: 'negotiating',
        },
        filter: { id: 'b-5' },
      },
      {
        op: 'db.delete',
        target: 'procurement_batches',
        filter: { id: 'b-5' },
      },
    ]);
  });

  it('always masks PII in raw_source_text before saving to DB (Luật F)', async () => {
    const { sanitizeTextForStorage } = await import('@/lib/procurement-actions');
    const cleaned = sanitizeTextForStorage(
      'Xưởng báo giá 75k/cái, liên hệ Zalo 0987654321 hoặc STK: 19031112223334 Techcombank'
    );
    expect(cleaned).not.toContain('0987654321');
    expect(cleaned).not.toContain('19031112223334');
    expect(cleaned).toContain('[SĐT_ĐÃ_ẨN]');
    expect(cleaned).toContain('[STK_ĐÃ_ẨN]');
  });
});
