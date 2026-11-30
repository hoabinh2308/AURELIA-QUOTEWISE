import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  calculateMaxAllowableLandedCost,
  evaluateBatchQuotes,
  getDefaultWeightsForMode,
  sortEvaluatedQuotes,
} from '../src/lib/economics-engine';
import { toInput } from '../src/lib/quote-mapper';
import {
  buildStarterBatchInput,
  buildStarterQuoteInputs,
  DELETE_STARTER_DATA_BUTTON_LABEL,
  deleteStarterBatchesForUser,
  QUICK_PASTE_QUOTE_PRESETS,
  RECREATE_STARTER_DATA_BUTTON_LABEL,
  seedStarterBatchForUser,
  STARTER_BATCH_PREFIX,
  STARTER_BATCH_TITLE,
  STARTER_DATA_BUTTON_LABEL,
} from '../src/lib/starter-seed';
import type { Batch, Quote } from '../src/types/database';

function assertBatchConstraints(payload: Record<string, unknown>) {
  expect(['starter_test', 'regular_restock', 'campaign_urgent']).toContain(payload.procurement_mode);
  expect(Number(payload.target_quantity)).toBeGreaterThanOrEqual(0);
  expect(Number(payload.usable_inventory ?? 0)).toBeGreaterThanOrEqual(0);
  if (payload.expected_selling_price !== null && payload.expected_selling_price !== undefined) {
    expect(Number(payload.expected_selling_price)).toBeGreaterThanOrEqual(0);
  }
  if (payload.platform_fee_percent !== null && payload.platform_fee_percent !== undefined) {
    expect(Number(payload.platform_fee_percent)).toBeGreaterThanOrEqual(0);
    expect(Number(payload.platform_fee_percent)).toBeLessThanOrEqual(100);
  }
  if (payload.contingency_percent !== null && payload.contingency_percent !== undefined) {
    expect(Number(payload.contingency_percent)).toBeGreaterThanOrEqual(0);
    expect(Number(payload.contingency_percent)).toBeLessThanOrEqual(100);
  }
  if (payload.max_deposit_budget !== null && payload.max_deposit_budget !== undefined) {
    expect(Number(payload.max_deposit_budget)).toBeGreaterThanOrEqual(0);
  }
  expect(['domestic', 'foreign']).toContain(payload.sourcing_scope);
  expect(['kg', 'g', 'lb', 'oz']).toContain(payload.default_weight_unit);
  expect(['cm', 'inch', 'm']).toContain(payload.default_length_unit);
}

function assertQuoteConstraints(payload: Record<string, unknown>) {
  expect([
    'supplier_quote',
    'freight_rate',
    'invoice',
    'contract',
    'order_screenshot',
    'settlement',
    'other',
  ]).toContain(payload.doc_type);
  expect(['self_declared', 'verified', 'unknown']).toContain(payload.seller_type);
  expect(['text', 'file', 'manual']).toContain(payload.source_type);
  expect(['ex_factory', 'foreign_warehouse', 'delivered_shop', 'unknown']).toContain(
    payload.price_basis
  );
  expect(['confirmed', 'unconfirmed', 'included']).toContain(payload.shipping_status);
  expect(['confirmed', 'unconfirmed', 'included']).toContain(payload.vat_status);
  expect(['goods_only', 'total_order', 'unconfirmed']).toContain(payload.deposit_base);
  expect(['confirmed', 'unconfirmed']).toContain(payload.delivery_status);
  if (payload.unit_price !== null) expect(Number(payload.unit_price)).toBeGreaterThanOrEqual(0);
  if (payload.moq !== null) expect(Number(payload.moq)).toBeGreaterThanOrEqual(1);
  if (payload.shipping_fee !== null) expect(Number(payload.shipping_fee)).toBeGreaterThanOrEqual(0);
  if (payload.vat_percent !== null) {
    expect(Number(payload.vat_percent)).toBeGreaterThanOrEqual(0);
    expect(Number(payload.vat_percent)).toBeLessThanOrEqual(100);
  }
  if (payload.deposit_percent !== null) {
    expect(Number(payload.deposit_percent)).toBeGreaterThanOrEqual(0);
    expect(Number(payload.deposit_percent)).toBeLessThanOrEqual(100);
  }
  if (payload.conversion_factor !== null) {
    expect(Number(payload.conversion_factor)).toBeGreaterThan(0);
  }
  if (payload.fx_rate !== null) {
    expect(Number(payload.fx_rate)).toBeGreaterThan(0);
  }
  if (payload.lead_time_days !== null) {
    expect(Number(payload.lead_time_days)).toBeGreaterThanOrEqual(0);
  }
}

function createInMemorySupabase() {
  const batches: Array<Record<string, unknown>> = [];
  const quotes: Array<Record<string, unknown>> = [];
  const planVersions: Array<Record<string, unknown>> = [];
  let seq = 1;

  const client = {
    auth: {
      async getUser() {
        return { data: { user: { id: 'user-p4' } }, error: null };
      },
    },
    storage: {
      from() {
        return {
          async remove() {
            return { data: [], error: null };
          },
        };
      },
    },
    from(table: string) {
      const store =
        table === 'procurement_batches'
          ? batches
          : table === 'plan_versions'
            ? planVersions
            : quotes;
      return {
        select() {
          return {
            async order() {
              return { data: [...store], error: null };
            },
            async eq(col: string, val: unknown) {
              return { data: store.filter((row) => row[col] === val), error: null };
            },
          };
        },
        insert(payload: Record<string, unknown>) {
          if (table === 'procurement_batches') assertBatchConstraints(payload);
          if (table === 'supplier_quotes') assertQuoteConstraints(payload);
          const id = `${table}-${seq++}`;
          const row = {
            id,
            status: 'open',
            selected_quote_id: null,
            selection_note: null,
            what_if_overrides: null,
            created_at: '2026-11-29T00:00:00Z',
            updated_at: '2026-11-29T00:00:00Z',
            ...payload,
          };
          store.push(row);
          return {
            select() {
              return {
                async single() {
                  return { data: { id }, error: null };
                },
              };
            },
          };
        },
        update(payload: Record<string, unknown>) {
          return {
            eq(col: string, val: unknown) {
              const target = store.find((r) => r[col] === val);
              if (target) Object.assign(target, payload);
              return {
                select() {
                  return {
                    async single() {
                      return { data: target ? { id: target.id } : null, error: null };
                    },
                  };
                },
                then(resolve: (v: { data: unknown; error: null }) => void) {
                  resolve({ data: target ?? null, error: null });
                },
              };
            },
          };
        },
        delete() {
          return {
            async eq(col: string, val: unknown) {
              if (table === 'supplier_quotes') {
                // Mô phỏng chính xác trigger trg_plan_versions_immutable trên Supabase:
                // Xóa quote khi vẫn còn plan_versions tham chiếu quote_id -> ON DELETE SET NULL -> UPDATE bị chặn P0001
                const referenced = planVersions.some((pv) => pv.quote_id === val);
                if (referenced) {
                  return {
                    data: null,
                    error: {
                      code: 'P0001',
                      message: 'plan_versions is immutable; create a new version instead',
                    },
                  };
                }
              }
              if (table === 'procurement_batches') {
                // ON DELETE CASCADE lên plan_versions (pg_trigger_depth() > 1 được phép) và ON DELETE SET NULL lên supplier_quotes
                for (let i = planVersions.length - 1; i >= 0; i -= 1) {
                  if (planVersions[i].batch_id === val) planVersions.splice(i, 1);
                }
                for (const q of quotes) {
                  if (q.batch_id === val) q.batch_id = null;
                }
              }
              for (let i = store.length - 1; i >= 0; i -= 1) {
                if (store[i][col] === val) store.splice(i, 1);
              }
              return { data: null, error: null };
            },
          };
        },
      };
    },
  };

  return { client, batches, quotes, planVersions };
}

describe('P4 — Bộ khởi tạo trải nghiệm 1 cú bấm, xóa dữ liệu [Mẫu] và chip dán nhanh', () => {
  it('tạo đợt [Mẫu] + 3 báo giá qua hàm dùng chung, đạt đúng check constraint và kịch bản kết quả từ economics-engine', async () => {
    const { client, batches, quotes } = createInMemorySupabase();
    const seeded = await seedStarterBatchForUser(client as never);

    expect(seeded.error).toBeNull();
    expect(seeded.batchId).toBeTruthy();
    expect(batches).toHaveLength(1);
    expect(quotes).toHaveLength(3);

    const batch = batches[0] as unknown as Batch;
    expect(batch.title).toBe(STARTER_BATCH_TITLE);
    expect(batch.title.startsWith(STARTER_BATCH_PREFIX)).toBe(true);
    expect(batch.target_quantity).toBe(200);
    expect(batch.usable_inventory).toBe(0);
    expect(batch.expected_selling_price).toBe(150000);
    expect(batch.platform_fee_percent).toBe(10);
    expect(batch.target_profit_per_unit).toBe(30000);
    expect(batch.contingency_percent).toBe(5);
    expect(batch.max_deposit_budget).toBe(8000000);
    expect(batch.sourcing_scope).toBe('domestic');
    expect(batch.default_currency).toBe('VND');

    // Trần giá vốn phải đúng 100.000đ/SP (150k - 10% sàn - 5k chi phí bán khác - 30k lãi mục tiêu)
    const ceiling = calculateMaxAllowableLandedCost({
      sellingPrice: batch.expected_selling_price,
      platformFeePercent: batch.platform_fee_percent,
      sellingFeeLines: batch.selling_fee_lines,
      targetProfitPerUnit: batch.target_profit_per_unit ?? null,
    });
    expect(ceiling.maxAllowableLandedCost).toBe(100000);

    // Chạy economics-engine thật với 3 báo giá đã seed
    const quoteInputs = (quotes as unknown as Quote[]).map((q) => toInput(q));
    const weights = getDefaultWeightsForMode(batch.procurement_mode);
    const evaluated = evaluateBatchQuotes(
      {
        procurementMode: batch.procurement_mode,
        targetQuantity: batch.target_quantity,
        usableInventory: batch.usable_inventory,
        unitLabel: batch.unit_label,
        expectedSellingPrice: batch.expected_selling_price,
        platformFeePercent: batch.platform_fee_percent,
        maxDepositBudget: batch.max_deposit_budget,
        contingencyPercent: batch.contingency_percent ?? null,
        requiredDeliveryDate: batch.required_delivery_date,
        weights,
      },
      quoteInputs
    );
    const sorted = sortEvaluatedQuotes(evaluated, 'unit_cost_asc');

    // #1: Xưởng Gốm An Lạc — Đủ dữ liệu xác nhận, giá vốn/SP thấp nhất, trong hạn mức 8tr
    const anLac = sorted[0];
    expect(anLac.supplierName).toBe('Xưởng Gốm An Lạc');
    expect(anLac.confirmationState).toBe('confirmed');
    expect(anLac.missingItems).toEqual([]);
    expect(anLac.landedCostPerUnit).toBe(70000);
    expect(anLac.cashRequiredToday).toBe(4200000);
    expect(anLac.depositBudgetExceeded).toBe(false);
    expect(anLac.landedCostPerUnit!).toBeLessThan(ceiling.maxAllowableLandedCost!);

    // #2: Xưởng Hưng Thịnh — đơn giá thấp nhất (62k) nhưng MOQ 300 (dư 100), giá vốn/SP cao hơn An Lạc, vượt hạn mức 8tr
    const hungThinh = sorted[1];
    expect(hungThinh.supplierName).toBe('Xưởng Hưng Thịnh');
    expect(hungThinh.confirmationState).toBe('confirmed');
    expect(hungThinh.appliedUnitPrice).toBe(62000);
    expect(hungThinh.appliedUnitPrice!).toBeLessThan(anLac.appliedUnitPrice!);
    expect(hungThinh.excessMoqUnits).toBe(100);
    expect(hungThinh.landedCostPerUnit).toBe(77760);
    expect(hungThinh.landedCostPerUnit!).toBeGreaterThan(anLac.landedCostPerUnit!);
    expect(hungThinh.cashRequiredToday).toBe(11664000);
    expect(hungThinh.depositBudgetExceeded).toBe(true);
    expect(hungThinh.depositOverBudgetAmount).toBe(3664000);

    // Nhóm Chờ xác nhận: Xưởng Minh Phát — kèm 2-3 điểm cần hỏi
    const minhPhat = sorted[2];
    expect(minhPhat.supplierName).toBe('Xưởng Minh Phát');
    expect(minhPhat.confirmationState).toBe('pending_confirmation');
    expect(minhPhat.missingItems.length).toBeGreaterThanOrEqual(2);
    expect(minhPhat.missingItems.length).toBeLessThanOrEqual(3);
    expect(minhPhat.missingItems).toContain('Phí giao hàng');
    expect(minhPhat.missingItems).toContain('Thuế VAT');
    expect(minhPhat.negotiationQuestions.length).toBeGreaterThanOrEqual(2);
    expect(minhPhat.negotiationQuestions.length).toBeLessThanOrEqual(3);
  });

  it('xóa đúng đợt có tiền tố [Mẫu] cùng các báo giá đi kèm mà không đụng tới đợt thật của shop', async () => {
    const { client, batches, quotes } = createInMemorySupabase();
    batches.push({
      id: 'real-batch-1',
      title: 'Đợt áo khoác thật',
      product_name: 'Áo khoác',
      procurement_mode: 'starter_test',
      target_quantity: 50,
    });
    quotes.push({
      id: 'real-quote-1',
      batch_id: 'real-batch-1',
      supplier_name: 'Xưởng Thật',
      source_file_path: null,
    });

    const seeded = await seedStarterBatchForUser(client as never);
    expect(seeded.error).toBeNull();
    expect(batches).toHaveLength(2);
    expect(quotes).toHaveLength(4);

    const delRes = await deleteStarterBatchesForUser(client as never);
    expect(delRes.error).toBeNull();
    expect(delRes.deletedCount).toBe(1);
    expect(batches).toHaveLength(1);
    expect(batches[0].id).toBe('real-batch-1');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].id).toBe('real-quote-1');
  });

  it('Q5: xóa sạch đợt [Mẫu] đã chốt có plan_versions mà không dính lỗi P0001, và thẻ Xóa dữ liệu mẫu dùng thông báo riêng', async () => {
    const { client, batches, quotes, planVersions } = createInMemorySupabase();
    const seeded = await seedStarterBatchForUser(client as never);
    expect(seeded.error).toBeNull();
    expect(batches).toHaveLength(1);
    expect(quotes).toHaveLength(3);

    // Giả lập người dùng đã chốt xưởng cho đợt [Mẫu] -> phát sinh plan_versions tham chiếu quote_id
    planVersions.push({
      id: 'pv-1',
      batch_id: seeded.batchId,
      quote_id: quotes[0].id,
      version_number: 1,
    });

    const delRes = await deleteStarterBatchesForUser(client as never);
    expect(delRes.error).toBeNull();
    expect(delRes.deletedCount).toBe(1);
    expect(batches).toHaveLength(0);
    expect(quotes).toHaveLength(0);
    expect(planVersions).toHaveLength(0);

    // Tạo lại bộ mẫu mới sau khi xóa vẫn thành công
    const reseeded = await seedStarterBatchForUser(client as never);
    expect(reseeded.error).toBeNull();
    expect(batches).toHaveLength(1);
    expect(quotes).toHaveLength(3);

    const root = path.resolve(__dirname, '..');
    const settingsSrc = fs.readFileSync(
      path.join(root, 'src', 'app', '(workspace)', 'settings', 'page.tsx'),
      'utf8'
    );
    expect(settingsSrc).toContain('starterNotice');
    expect(settingsSrc).toContain('{starterBatchCount > 0 ? (');
    expect(settingsSrc).toContain('RECREATE_STARTER_DATA_BUTTON_LABEL');
    expect(RECREATE_STARTER_DATA_BUTTON_LABEL).toBe('Tạo lại dữ liệu mẫu');
    expect(settingsSrc).toContain('Hiện có 0 đợt bắt đầu bằng');
  });

  it('khai báo đúng 2 chip dán báo giá tiếng Việt/tiếng Trung và gắn vào UI Dashboard, Đợt nhập, Cài đặt, Ngăn báo giá', () => {
    expect(STARTER_DATA_BUTTON_LABEL).toBe('Dùng dữ liệu mẫu');
    expect(DELETE_STARTER_DATA_BUTTON_LABEL).toBe('Xóa dữ liệu mẫu');
    expect(QUICK_PASTE_QUOTE_PRESETS.vi.label).toBe('Dán báo giá mẫu (tiếng Việt)');
    expect(QUICK_PASTE_QUOTE_PRESETS.vi.text).toContain('70.000đ/cái');
    expect(QUICK_PASTE_QUOTE_PRESETS.vi.text).toContain('66.000đ/cái');
    expect(QUICK_PASTE_QUOTE_PRESETS.zh.label).toBe('Dán báo giá mẫu (tiếng Trung)');
    expect(QUICK_PASTE_QUOTE_PRESETS.zh.text).toContain('起订量300个');
    expect(QUICK_PASTE_QUOTE_PRESETS.zh.text).toContain('单价18元');

    const root = path.resolve(__dirname, '..');
    const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

    expect(read('src/hooks/useSampleDataOffer.ts')).toContain('seedStarterBatchForUser');
    expect(read('src/app/(workspace)/dashboard/page.tsx')).toContain('useSampleDataOffer');
    expect(read('src/app/(workspace)/cong-viec/page.tsx')).toContain('useSampleDataOffer');
    expect(read('src/app/(workspace)/settings/page.tsx')).toContain('deleteStarterBatchesForUser');
    expect(read('src/app/(workspace)/settings/page.tsx')).toContain('seedStarterBatchForUser');
    expect(read('src/components/quotes/QuoteExtractionDrawer.tsx')).toContain('QUICK_PASTE_QUOTE_PRESETS');
    expect(read('src/components/quotes/QuoteExtractionDrawer.tsx')).toContain('saveQuoteRecord');
    expect(read('src/components/batches/BatchFormModal.tsx')).toContain('createBatchRecord');

    // Đảm bảo starter-seed chỉ gọi hàm dùng chung, không viết trực tiếp .insert(...)
    const starterSeedSrc = read('src/lib/starter-seed.ts');
    expect(starterSeedSrc).not.toContain('.insert(');
    expect(buildStarterBatchInput().title).toBe(STARTER_BATCH_TITLE);
    expect(buildStarterQuoteInputs('b-1')).toHaveLength(3);
  });
});
