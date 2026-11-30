import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 1A.7 — AI explanation number guard, counterparty drafting, NL quick input & failure preservation (Ca 16, 17, 18)', () => {
  it('Ca nghiệm thu 16: blocks AI explanation containing any number absent from engine output and falls back to engine-built text', async () => {
    const engine = await import('@/lib/economics-engine');
    const guard = await import('@/lib/ai/explanation-guard');

    const [evalRes] = engine.evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 100,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: null,
        platformFeePercent: null,
        maxDepositBudget: 4_500_000,
        requiredDeliveryDate: null,
        weights: { cost: 60, deposit: 20, speed: 20 },
      },
      [
        {
          id: 'q-c16',
          supplierName: 'Xưởng 80%',
          unitPrice: 60_000,
          quotedUnit: 'cái',
          moq: 100,
          priceTiers: [],
          shippingFee: 520_000,
          shippingStatus: 'confirmed',
          vatPercent: null,
          vatStatus: 'included',
          depositPercent: 80,
          depositBase: 'goods_only',
          depositVariants: [
            {
              id: 'v80',
              label: 'Cọc 80% + phí 1,2%',
              depositPercent: 80,
              depositBase: 'goods_only',
              buyingAgentFeePercent: 1.2,
              collectAgentFeeUpfront: true,
            },
          ],
          estimatedDeliveryDate: '2026-12-10',
          leadTimeDays: 5,
          deliveryStatus: 'confirmed',
          commercialRiskFlags: [],
          isReviewedByUser: true,
        },
      ]
    );

    // AI bịa thêm số 950.000 đ (hoặc 15%) không có trong output engine
    const hallucinatedExplanation =
      'Phương án cọc 80% có tiền hàng 6.000.000 đ, nhưng bạn cần chuyển thêm 950.000 đ phí ẩn ngoài hệ thống nên vượt trần 372.000 đ.';

    const blocked = guard.verifyAiExplanation({
      aiText: hallucinatedExplanation,
      evaluation: evalRes,
      maxCashToday: 4_500_000,
    });

    expect(blocked.accepted).toBe(false);
    expect(blocked.blockedNumbers).toContain(950_000);
    expect(blocked.source).toBe('engine_fallback');
    expect(blocked.text).not.toContain('950.000');
    expect(blocked.text).toContain('4.872.000');
    expect(blocked.text).toContain('372.000');

    // Lời giải thích chỉ chứa đúng các số nằm trong output engine thì được chấp nhận
    const validAiExplanation =
      'Với 100 cái đơn giá 60.000 đ, phương án cọc 80% cần chuyển hôm nay 4.872.000 đ (vượt trần 4.500.000 đ mất 372.000 đ), tổng đã biết 6.592.000 đ.';
    const accepted = guard.verifyAiExplanation({
      aiText: validAiExplanation,
      evaluation: evalRes,
      maxCashToday: 4_500_000,
    });
    expect(accepted.accepted).toBe(true);
    expect(accepted.blockedNumbers).toEqual([]);
    expect(accepted.source).toBe('ai_verified');
  });

  it('Ca nghiệm thu 17: AI error/timeout/quota keeps manual form open, preserves pasted text, and retry after failure does not consume daily quota', async () => {
    const { executeStructuredAiTask } = await import('@/lib/ai/gateway');
    const { QUOTE_EXTRACTION_PROMPT } = await import('@/lib/ai/prompts');

    const aiRunsTable: Array<Record<string, unknown>> = [];
    const fakeDb = {
      from(table: string) {
        return {
          select(_cols: string) {
            return {
              eq(_c1: string, uid: string) {
                return {
                  eq(_c2: string, status: string) {
                    return {
                      async gte() {
                        const matched = aiRunsTable.filter(
                          (r) => r.user_id === uid && r.status === status
                        );
                        return { count: matched.length, data: matched, error: null };
                      },
                    };
                  },
                };
              },
            };
          },
          async insert(payload: Record<string, unknown>) {
            if (table === 'ai_runs') aiRunsTable.push(payload);
            return { error: null };
          },
        };
      },
      async rpc() {
        return { data: 0, error: null };
      },
    };

    const env = {
      AI_PROVIDER: 'gemini',
      AI_MODEL: 'gemini-2.5-flash',
      AI_API_KEY: 'test-key',
      AI_DAILY_USER_CALL_LIMIT: '1', // Chỉ đúng 1 lượt thành công mỗi ngày
      AI_DAILY_SYSTEM_COST_CAP_USD: '5',
      AI_PRICE_INPUT_PER_1M_USD: '0.1',
      AI_PRICE_OUTPUT_PER_1M_USD: '0.4',
    };

    // Lần 1: AI lỗi / quá thời gian giữa chừng -> status = 'failed', KHÔNG được trừ hạn mức ngày!
    const failedOutcome = await executeStructuredAiTask({
      supabase: fakeDb as never,
      userId: 'u-17',
      prompt: QUOTE_EXTRACTION_PROMPT,
      userText: 'Áo thun 100 cái giá 60.000đ',
      env,
      providers: {
        gemini: {
          providerId: 'gemini',
          async generateStructuredJson() {
            throw new Error('Request timeout after 15000ms');
          },
        },
      },
    });
    expect(failedOutcome.ok).toBe(false);
    if (!failedOutcome.ok) {
      expect(failedOutcome.userMessage).toMatch(/không trừ hạn mức|nhập thủ công/i);
    }

    // Lần 2: Thử lại ngay (dù limit = 1) vẫn thành công vì lượt lỗi không tính vào quota!
    const retryOutcome = await executeStructuredAiTask({
      supabase: fakeDb as never,
      userId: 'u-17',
      prompt: QUOTE_EXTRACTION_PROMPT,
      userText: 'Áo thun 100 cái giá 60.000đ',
      env,
      providers: {
        gemini: {
          providerId: 'gemini',
          async generateStructuredJson() {
            return {
              rawJsonText: JSON.stringify({
                supplier_name: 'Xưởng Test Lỗi',
                supplier_contact: null,
                quoted_item_name: 'Áo thun',
                quoted_unit: 'cái',
                unit_price: 60000,
                currency: 'VND',
                moq: 100,
                price_tiers: [],
                shipping_fee: null,
                shipping_status: 'unconfirmed',
                vat_percent: null,
                vat_status: 'unconfirmed',
                deposit_percent: null,
                deposit_base: 'unconfirmed',
                estimated_delivery_date: null,
                lead_time_days: null,
                delivery_status: 'unconfirmed',
                quote_valid_until: null,
                ai_ambiguities: [],
                commercial_risk_flags: [],
              }),
              model: 'gemini-2.5-flash',
              inputTokens: 100,
              outputTokens: 50,
            };
          },
        },
      },
    });
    expect(retryOutcome.ok).toBe(true);

    // Lần 3: Đã hết 1 lượt thành công -> bị chặn rõ lý do
    const thirdOutcome = await executeStructuredAiTask({
      supabase: fakeDb as never,
      userId: 'u-17',
      prompt: QUOTE_EXTRACTION_PROMPT,
      userText: 'Áo thun 100 cái giá 60.000đ',
      env,
      providers: {
        gemini: {
          providerId: 'gemini',
          async generateStructuredJson() {
            return { rawJsonText: '{}', model: 'gemini-2.5-flash', inputTokens: 1, outputTokens: 1 };
          },
        },
      },
    });
    expect(thirdOutcome.ok).toBe(false);
    if (!thirdOutcome.ok) {
      expect(thirdOutcome.code).toBe('user_daily_quota_exceeded');
    }

    const drawerSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );
    expect(drawerSrc).toContain('Hãy nhập thủ công bên phải');
  });

  it('Ca nghiệm thu 18: natural language input "nhập 100 cái 60k" asks follow-up for sellingPrice and platformFee without guessing 0', async () => {
    const nl = await import('@/lib/ai/nl-parser');
    const engine = await import('@/lib/economics-engine');

    const incomplete = nl.validateNaturalLanguageQuickParams({
      unit_import_price: 60_000,
      quantity: 100,
      shipping_fee: null,
      selling_price: null,
      platform_fee_percent: null,
      platform_fee_amount: null,
      other_selling_costs: null,
      target_profit_per_unit: null,
      available_capital: null,
      deposit_percent: null,
      volumetric_check_requested: false,
      follow_up_questions: [],
    });

    // Không tự điền 0 cho giá bán hay phí sàn
    expect(incomplete.params.sellingPrice).toBeNull();
    expect(incomplete.params.platformFeePercent).toBeNull();
    expect(incomplete.params.platformFeeAmount).toBeNull();
    expect(incomplete.missingQuestions.some((q: string) => /giá bán/i.test(q))).toBe(true);
    expect(incomplete.missingQuestions.some((q: string) => /phí sàn|phí bán/i.test(q))).toBe(true);

    // Engine chỉ tính phần đã biết (60.000đ/SP, 6.000.000 tổng hàng) và chưa tính trần giá vốn vì thiếu giá bán & phí sàn
    const calcIncomplete = engine.evaluateBasicQuickCalculator({
      unitImportPrice: incomplete.params.unitImportPrice,
      quantity: incomplete.params.quantity,
      shippingFee: incomplete.params.shippingFee,
      sellingPrice: incomplete.params.sellingPrice,
      platformFeePercent: incomplete.params.platformFeePercent,
      platformFeeAmount: incomplete.params.platformFeeAmount,
      otherSellingCostsPerUnit: incomplete.params.otherSellingCostsPerUnit,
      targetProfitPerUnit: incomplete.params.targetProfitPerUnit,
      availableCapital: incomplete.params.availableCapital,
    });
    expect(calcIncomplete.totalImportCashNeeded).toBe(6_000_000);
    expect(calcIncomplete.maxAllowableLandedCost).toBeNull();

    // Khi người dùng bổ sung đủ giá bán 150k, phí sàn 20%, vốn 5 triệu -> engine tính đủ & cho phép sửa trên form
    const complete = nl.validateNaturalLanguageQuickParams({
      unit_import_price: 60_000,
      quantity: 100,
      shipping_fee: null,
      selling_price: 150_000,
      platform_fee_percent: 20,
      platform_fee_amount: null,
      other_selling_costs: null,
      target_profit_per_unit: 20_000,
      available_capital: 5_000_000,
      deposit_percent: null,
      volumetric_check_requested: false,
      follow_up_questions: [],
    });
    const calcComplete = engine.evaluateBasicQuickCalculator(complete.params);
    expect(calcComplete.maxAllowableLandedCost).toBe(100_000); // 150k - 30k (20%) - 20k = 100k
    expect(calcComplete.exceedsAvailableCapital).toBe(true);
  });

  it('provides counterparty message drafting prompts and UI controls (copy-only, never auto-sends)', async () => {
    const prompts = await import('@/lib/ai/prompts');
    expect(prompts.COUNTERPARTY_MESSAGE_PROMPT).toBeDefined();
    expect(prompts.EXPLANATION_PROMPT).toBeDefined();
    expect(prompts.NL_QUICK_INPUT_PROMPT).toBeDefined();

    const assistRoute = fs.readFileSync(
      path.join(root, 'src', 'app', 'api', 'ai-assist', 'route.ts'),
      'utf8'
    );
    expect(assistRoute).toContain('executeStructuredAiTask');

    const copilotSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'batches', 'NegotiationCopilot.tsx'),
      'utf8'
    );
    expect(copilotSrc).toContain('Hãng vận chuyển');
    expect(copilotSrc).toContain('Bên mua hộ');
    expect(copilotSrc).toContain('Sao chép');
  });
});
