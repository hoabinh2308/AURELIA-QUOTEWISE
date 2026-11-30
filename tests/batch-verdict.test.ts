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
  buildBatchVerdict,
  formatMissingItemLabel,
  getNextActions,
} from '../src/lib/batch-verdict';
import {
  buildStarterBatchInput,
  buildStarterQuoteInputs,
} from '../src/lib/starter-seed';
import type { Batch, Quote } from '../src/types/database';

function makeBatchFromStarter(overrides: Partial<Batch> = {}): Batch {
  const input = buildStarterBatchInput(new Date('2026-11-29T00:00:00Z'));
  const w = getDefaultWeightsForMode(input.procurement_mode);
  return {
    id: 'b-p5',
    user_id: 'u-1',
    title: input.title,
    product_name: input.product_name,
    unit_label: input.unit_label ?? 'cái',
    procurement_mode: input.procurement_mode,
    target_quantity: input.target_quantity,
    usable_inventory: input.usable_inventory ?? 0,
    expected_selling_price: input.expected_selling_price ?? null,
    platform_fee_percent: input.platform_fee_percent ?? 0,
    target_profit_per_unit: input.target_profit_per_unit ?? null,
    contingency_percent: input.contingency_percent ?? null,
    selling_fee_lines: input.selling_fee_lines ?? [],
    max_deposit_budget: input.max_deposit_budget ?? null,
    required_delivery_date: input.required_delivery_date ?? null,
    sourcing_scope: 'domestic',
    origin_country_code: 'VN',
    default_currency: 'VND',
    default_weight_unit: 'kg',
    default_length_unit: 'cm',
    weight_cost: w.cost,
    weight_deposit: w.deposit,
    weight_speed: w.speed,
    selected_quote_id: null,
    selection_note: null,
    status: 'open',
    created_at: '2026-11-29T00:00:00Z',
    updated_at: '2026-11-29T00:00:00Z',
    ...overrides,
  };
}

function makeQuotesFromStarter(batchId = 'b-p5'): Quote[] {
  const inputs = buildStarterQuoteInputs(batchId, new Date('2026-11-29T00:00:00Z'));
  return inputs.map((qi, idx) => ({
    id: `q-${idx + 1}`,
    user_id: 'u-1',
    batch_id: batchId,
    doc_type: qi.doc_type ?? 'supplier_quote',
    supplier_name: qi.supplier_name,
    supplier_contact: null,
    seller_type: qi.seller_type ?? 'unknown',
    payee_name: null,
    inspection_plan: null,
    source_type: qi.source_type ?? 'text',
    raw_source_text: qi.raw_source_text ?? null,
    source_language: qi.source_language ?? 'vi',
    translated_text: null,
    source_file_path: null,
    source_file_mime: null,
    pii_masked_before_ai: true,
    source_ref: {},
    field_provenance: {},
    prompt_version: null,
    quoted_item_name: qi.quoted_item_name ?? null,
    quoted_unit: qi.quoted_unit ?? 'cái',
    conversion_factor: null,
    currency: qi.currency ?? 'VND',
    fx_rate: null,
    fx_rate_date: null,
    fx_rate_source: null,
    price_basis: qi.price_basis ?? 'unknown',
    unit_price: qi.unit_price,
    moq: qi.moq,
    price_tiers: qi.price_tiers ?? [],
    shipping_fee: qi.shipping_fee,
    shipping_status: qi.shipping_status,
    vat_percent: qi.vat_percent,
    vat_status: qi.vat_status,
    deposit_percent: qi.deposit_percent,
    deposit_base: qi.deposit_base,
    deposit_variants: [],
    estimated_delivery_date: qi.estimated_delivery_date ?? null,
    lead_time_days: qi.lead_time_days ?? null,
    delivery_status: qi.delivery_status,
    quote_valid_until: null,
    ai_ambiguities: qi.ai_ambiguities ?? [],
    commercial_risk_flags: qi.commercial_risk_flags ?? [],
    is_reviewed_by_user: qi.is_reviewed_by_user,
    what_if_overrides: null,
    user_notes: qi.user_notes ?? null,
    created_at: '2026-11-29T00:00:00Z',
    updated_at: '2026-11-29T00:00:00Z',
  }));
}

function evaluate(batch: Batch, quotes: Quote[]) {
  const ceilingCalc = calculateMaxAllowableLandedCost({
    sellingPrice: batch.expected_selling_price,
    platformFeePercent: batch.platform_fee_percent,
    sellingFeeLines:
      batch.selling_fee_lines && batch.selling_fee_lines.length > 0
        ? batch.selling_fee_lines
        : undefined,
    targetProfitPerUnit: batch.target_profit_per_unit ?? null,
  });
  const results = sortEvaluatedQuotes(
    evaluateBatchQuotes(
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
        weights: {
          cost: batch.weight_cost,
          deposit: batch.weight_deposit,
          speed: batch.weight_speed,
        },
      },
      quotes.map(toInput)
    ),
    'unit_cost_asc'
  );
  return { ceilingCalc, results };
}

describe('P5 — batch-verdict: buildBatchVerdict & getNextActions', () => {
  it('Ca 1 (Có xưởng đạt — dữ liệu mẫu P4): chọn Xưởng Gốm An Lạc, nhắc tới Hưng Thịnh, có việc hỏi Minh Phát và Chốt chọn xưởng', () => {
    const batch = makeBatchFromStarter();
    const quotes = makeQuotesFromStarter();
    const { ceilingCalc, results } = evaluate(batch, quotes);

    const verdict = buildBatchVerdict({ batch, results, ceilingCalc });
    expect(verdict.status).toBe('recommended');
    expect(verdict.headline).toBe('Nên chọn: Xưởng Gốm An Lạc');
    expect(verdict.primarySupplierName).toBe('Xưởng Gốm An Lạc');

    // 4 số từ economics-engine (giá vốn cận trên khi có dự phòng 5%)
    expect(verdict.metrics?.usesUpperBound).toBe(true);
    expect(verdict.metrics?.landedCostPerUnit).toBe(73500);
    expect(verdict.metrics?.unitGrossProfit).toBe(65000);
    expect(verdict.metrics?.cashRequiredToday).toBe(4200000);
    expect(verdict.metrics?.maxTotalCapital).toBe(14700000);
    expect(verdict.metrics?.maxAllowableLandedCost).toBe(100000);
    expect(verdict.metrics?.depositBudgetExceeded).toBe(false);

    // Lý do nhắc tới Hưng Thịnh và vượt hạn mức chuyển hôm nay
    expect(verdict.reason).toContain('Xưởng Gốm An Lạc');
    expect(verdict.reason).toContain('Xưởng Hưng Thịnh');
    expect(verdict.reason).toContain('vượt hạn mức chuyển hôm nay');

    // Ghi chú còn 1 báo giá Chờ xác nhận
    expect(verdict.pendingNotice).toContain('Còn 1 báo giá thiếu dữ liệu');
    expect(verdict.pendingNotice).toContain('Phí giao hàng');
    expect(verdict.pendingNotice).toContain('Thuế VAT');

    // Việc tiếp theo: tối đa 3 mục, có hỏi Minh Phát & Chốt chọn xưởng
    const actions = getNextActions({ batch, results, quotes, ceilingCalc, verdict });
    expect(actions.length).toBeGreaterThanOrEqual(2);
    expect(actions.length).toBeLessThanOrEqual(3);
    expect(actions.some((a) => a.actionType === 'open_prep_negotiate' && a.label.includes('Xưởng Minh Phát'))).toBe(true);
    expect(actions.some((a) => a.actionType === 'finalize_quote' && a.ctaLabel === 'Chốt chọn xưởng' && a.quoteId === 'q-1')).toBe(true);
  });

  it('Ca 1b (Hòa giá vốn/SP): ưu tiên xưởng có tiền chuyển hôm nay thấp hơn', () => {
    const batch = makeBatchFromStarter({ contingency_percent: 0 });
    const base = makeQuotesFromStarter()[0];
    const qA: Quote = { ...base, id: 'q-a', supplier_name: 'Xưởng Cọc Cao', deposit_percent: 40 };
    const qB: Quote = { ...base, id: 'q-b', supplier_name: 'Xưởng Cọc Thấp', deposit_percent: 20 };
    const { ceilingCalc, results } = evaluate(batch, [qA, qB]);

    const verdict = buildBatchVerdict({ batch, results, ceilingCalc });
    expect(verdict.status).toBe('recommended');
    expect(verdict.headline).toBe('Nên chọn: Xưởng Cọc Thấp');
    expect(verdict.metrics?.cashRequiredToday).toBe(2800000);
  });

  it('Ca 2 (Không xưởng nào đạt): nêu xưởng gần đạt nhất và mức vượt đ/SP hoặc đ tiền chuyển', () => {
    const batch = makeBatchFromStarter({
      // Trần giá vốn = 150k - 15k - 5k - 65k = 65.000đ/SP (thấp hơn An Lạc 73.500đ/SP & Hưng Thịnh 81.648đ/SP)
      target_profit_per_unit: 65000,
      max_deposit_budget: 8000000,
    });
    const quotes = makeQuotesFromStarter().slice(0, 2); // An Lạc & Hưng Thịnh
    const { ceilingCalc, results } = evaluate(batch, quotes);

    const verdict = buildBatchVerdict({ batch, results, ceilingCalc });
    expect(verdict.status).toBe('none_qualified');
    expect(verdict.headline).toBe('Chưa xưởng nào đạt trần. Gần nhất: Xưởng Gốm An Lạc');
    expect(verdict.metrics?.costOverCeilingPerUnit).toBe(8500); // 73.500 - 65.000
    expect(verdict.reason).toContain('vượt trần giá vốn');
    expect(verdict.reason).toContain('8.500 đ/SP');

    const actions = getNextActions({ batch, results, quotes, ceilingCalc, verdict });
    expect(actions.some((a) => a.actionType === 'open_prep_negotiate')).toBe(true);
    expect(actions.some((a) => a.actionType === 'finalize_quote')).toBe(false);
  });

  it('Ca 3 (Chỉ có báo giá chờ xác nhận): báo thiếu dữ liệu và không hiện nút Chốt', () => {
    const batch = makeBatchFromStarter();
    const quotes = [makeQuotesFromStarter()[2]]; // Chỉ Xưởng Minh Phát
    const { ceilingCalc, results } = evaluate(batch, quotes);

    const verdict = buildBatchVerdict({ batch, results, ceilingCalc });
    expect(verdict.status).toBe('pending_only');
    expect(verdict.pendingNotice).toContain('Còn 1 báo giá thiếu dữ liệu');
    expect(verdict.pendingNotice).toContain('Phí giao hàng');

    const actions = getNextActions({ batch, results, quotes, ceilingCalc, verdict });
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions.length).toBeLessThanOrEqual(3);
    expect(actions.some((a) => a.actionType === 'open_prep_negotiate')).toBe(true);
    expect(actions.some((a) => a.actionType === 'finalize_quote')).toBe(false);
  });

  it('Ca 4 (Đã chốt): hiện Đã chốt và chuyển Việc tiếp theo sang chuỗi thanh toán cọc -> vận đơn -> kiểm kho -> sao kê', () => {
    const batch = makeBatchFromStarter({ status: 'selected', selected_quote_id: 'q-1' });
    const quotes = makeQuotesFromStarter();
    const { ceilingCalc, results } = evaluate(batch, quotes);

    const verdict = buildBatchVerdict({ batch, results, ceilingCalc });
    expect(verdict.status).toBe('finalized');
    expect(verdict.headline).toBe('Đã chốt: Xưởng Gốm An Lạc');

    const actionsInitial = getNextActions({
      batch,
      results,
      quotes,
      ceilingCalc,
      payments: [],
      shipments: [],
      receipts: [],
      settlements: [],
      verdict,
    });
    expect(actionsInitial.map((a) => a.ctaLabel)).toEqual([
      'Ghi thanh toán cọc',
      'Ghi vận đơn',
      'Nhập kiểm kho',
    ]);

    const actionsAfterReceiving = getNextActions({
      batch,
      results,
      quotes,
      ceilingCalc,
      payments: [{ id: 'p-1', paid_amount: 4200000 }],
      shipments: [{ id: 's-1' }],
      receipts: [{ id: 'r-1' }],
      settlements: [],
      verdict,
    });
    expect(actionsAfterReceiving.map((a) => a.ctaLabel)).toEqual(['Nhập sao kê']);
  });

  it('Ca 5 (Đợt chưa có báo giá & chứng từ chặn chốt) + kiểm tra gắn vào trang /batches/[id]', () => {
    const batch = makeBatchFromStarter();
    const { ceilingCalc, results } = evaluate(batch, []);
    const emptyVerdict = buildBatchVerdict({ batch, results, ceilingCalc });
    expect(emptyVerdict.status).toBe('empty');
    const emptyActions = getNextActions({ batch, results, quotes: [], ceilingCalc, verdict: emptyVerdict });
    expect(emptyActions).toHaveLength(1);
    expect(emptyActions[0].ctaLabel).toBe('Thêm báo giá đầu tiên');

    // Chứng từ bắt buộc trước cọc chưa đối chiếu sẽ chặn nút Chốt và ưu tiên Mở hồ sơ chứng từ
    const quotes = makeQuotesFromStarter();
    const evalWithQuotes = evaluate(batch, quotes);
    const blockedActions = getNextActions({
      batch,
      results: evalWithQuotes.results,
      quotes,
      ceilingCalc: evalWithQuotes.ceilingCalc,
      documents: [
        {
          id: 'doc-1',
          title: 'Hợp đồng cọc',
          status: 'not_received',
          required_before_deposit: true,
          quote_id: 'q-1',
        },
      ],
    });
    expect(blockedActions[0].actionType).toBe('open_prep_dossier');
    expect(blockedActions.some((a) => a.actionType === 'finalize_quote')).toBe(false);

    // Xác minh BatchVerdictCard được đặt trên ComparisonMatrix trong trang /batches/[id]
    const pageSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/app/(workspace)/batches/[id]/page.tsx'),
      'utf8'
    );
    const verdictIdx = pageSrc.indexOf('<BatchVerdictCard');
    const matrixIdx = pageSrc.indexOf('<ComparisonMatrix');
    expect(verdictIdx).toBeGreaterThan(-1);
    expect(matrixIdx).toBeGreaterThan(verdictIdx);
  });

  it('Q6: số ít/số nhiều, làm gọn chữ kỹ thuật, gộp 1 mục Việc tiếp theo có 2 nút và dẫn thẳng vào Mục cần kiểm tra', () => {
    // 1. formatMissingItemLabel & quote-mapper bỏ chữ kỹ thuật
    expect(formatMissingItemLabel('Đơn giá (suy ra chưa xác nhận)')).toBe(
      'Đơn giá (AI ước lượng, cần xác nhận)'
    );
    expect(formatMissingItemLabel('Quy đổi đơn vị (个 -> cái)')).toBe(
      'Đơn vị cần quy đổi: 个 -> cái'
    );

    const batch = makeBatchFromStarter();
    const pendingQuote: Quote = {
      ...makeQuotesFromStarter()[2],
      field_provenance: {
        shipping_fee: { source_ref: 'ship ~200k', certainty: 'inferred', confirmed_by_user: false },
      },
    };
    const mapped = toInput(pendingQuote);
    expect(mapped.unconfirmedInferredFields?.join(', ')).toContain('AI ước lượng, cần xác nhận');
    expect(mapped.unconfirmedInferredFields?.join(', ')).not.toContain('suy ra chưa xác nhận');

    // 2. Đúng số ít (1 báo giá) vs số nhiều (2 báo giá) ở pending_only
    const eval1 = evaluate(batch, [pendingQuote]);
    const verdict1 = buildBatchVerdict({
      batch,
      results: eval1.results,
      ceilingCalc: eval1.ceilingCalc,
    });
    expect(verdict1.status).toBe('pending_only');
    expect(verdict1.reason).not.toContain('1 báo giá đều');
    expect(verdict1.pendingNotice).not.toContain('suy ra chưa xác nhận');

    const pendingQuote2: Quote = { ...pendingQuote, id: 'q-4', supplier_name: 'Xưởng Phụ' };
    const eval2 = evaluate(batch, [pendingQuote, pendingQuote2]);
    const verdict2 = buildBatchVerdict({
      batch,
      results: eval2.results,
      ceilingCalc: eval2.ceilingCalc,
    });
    expect(verdict2.reason).toContain('Hiện có 2 báo giá đều đang ở nhóm Chờ xác nhận');

    // 3. Gộp các mục Việc tiếp theo cùng 1 báo giá thành 1 mục có đủ 2 nút 'Hỏi xưởng' và 'Rà soát báo giá'
    const actions1 = getNextActions({
      batch,
      results: eval1.results,
      quotes: [pendingQuote],
      ceilingCalc: eval1.ceilingCalc,
      verdict: verdict1,
    });
    expect(actions1).toHaveLength(1);
    const allBtnLabels = [
      actions1[0].ctaLabel,
      ...(actions1[0].secondaryActions ?? []).map((b) => b.ctaLabel),
    ];
    expect(allBtnLabels).toContain('Hỏi xưởng');
    expect(allBtnLabels).toContain('Rà soát báo giá');

    // 4. Xác minh UI BatchVerdictCard & QuoteExtractionDrawer
    const verdictCardSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/batches/BatchVerdictCard.tsx'),
      'utf8'
    );
    const drawerSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/quotes/QuoteExtractionDrawer.tsx'),
      'utf8'
    );
    expect(verdictCardSrc).toContain('Tạm tính, chưa xác nhận');
    expect(verdictCardSrc).toContain('secondaryActions');
    expect(drawerSrc).toContain(
      'Bấm Xác nhận ở từng dòng AI ước lượng, rồi bấm Lưu để đưa vào phép tính.'
    );
    expect(drawerSrc).toContain('reviewQueueRef');
    expect(drawerSrc).toContain('setHighlightedField(null), 2000');
  });
});
