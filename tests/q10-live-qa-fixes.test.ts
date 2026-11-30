import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAwaitingConfirmationHref } from '@/lib/dashboard-metrics';
import {
  computeTourPopoverPosition,
  resolveTourStep,
  TOUR_STEPS_BY_SCREEN,
} from '@/lib/tour-steps';
import { formatExplanationDisplay } from '@/lib/number-format';
import { buildBatchVerdict } from '@/lib/batch-verdict';
import {
  calculateMaxAllowableLandedCost,
  evaluateBatchQuotes,
  getDefaultWeightsForMode,
  sortEvaluatedQuotes,
} from '@/lib/economics-engine';
import { toInput } from '@/lib/quote-mapper';
import { buildStarterBatchInput, buildStarterQuoteInputs } from '@/lib/starter-seed';
import type { Batch, Quote } from '@/types/database';

describe('Q10 — Sửa 5 lỗi nhẹ từ lần test trên bản live', () => {
  it('1) resolveAwaitingConfirmationHref mở đúng /batches/[id] Bước 1 cuộn tới Chờ xác nhận khi báo giá nằm trong đợt', () => {
    const batches = [{ id: 'b-1' }, { id: 'b-2' }];
    const mk = (
      id: string,
      batch_id: string | null,
      is_reviewed_by_user: boolean
    ): Pick<Quote, 'batch_id' | 'is_reviewed_by_user' | 'ai_ambiguities' | 'field_provenance'> => ({
      batch_id,
      is_reviewed_by_user,
      ai_ambiguities: [],
      field_provenance: id ? {} : {},
    });

    // Báo giá chờ xác nhận chỉ nằm trong b-2
    expect(
      resolveAwaitingConfirmationHref(batches, [mk('q-ok', 'b-1', true), mk('q-wait', 'b-2', false)])
    ).toBe('/batches/b-2?tab=compare&section=unconfirmed');

    // Nhiều đợt đều có báo giá chờ xác nhận -> mở đợt đầu tiên (b-1)
    expect(
      resolveAwaitingConfirmationHref(batches, [
        mk('q-wait-2', 'b-2', false),
        mk('q-wait-1', 'b-1', false),
      ])
    ).toBe('/batches/b-1?tab=compare&section=unconfirmed');

    // Chỉ khi báo giá chờ xác nhận nằm ngoài đợt (hộp chờ) mới mở /cong-viec?tab=inbox
    expect(
      resolveAwaitingConfirmationHref(batches, [mk('q-inbox', null, false)])
    ).toBe('/cong-viec?tab=inbox');

    // Không có báo giá chờ xác nhận -> /cong-viec
    expect(resolveAwaitingConfirmationHref(batches, [mk('q-ok', 'b-1', true)])).toBe('/cong-viec');
  });

  it('2) Tour Dashboard đổi bước 1 khi đã có >= 1 đợt và hộp tour không che vùng KPI', () => {
    const rawStep1 = TOUR_STEPS_BY_SCREEN.dashboard[0];
    const withBatches = resolveTourStep('dashboard', rawStep1, {
      sampleOfferVisible: false,
      hasBatches: true,
    });
    expect(withBatches?.whatYouDo).toBe(
      'Đây là tổng quan các đợt nhập của bạn. Bấm vào một đợt để mở đúng chặng đang dừng.'
    );
    expect(withBatches?.whatYouDo).not.toContain('tạo đợt đầu tiên');
    expect(withBatches?.targetSelector).toBe('[data-tour="db-batch-row"]');

    // Kiểm tra hộp tour đặt không đè lên dải thẻ KPI
    const kpiBox = { top: 158, left: 288, width: 1100, height: 220 };
    const topBtnBox = { top: 96, left: 1200, width: 170, height: 42 };
    const pos = computeTourPopoverPosition({
      targetRect: topBtnBox,
      avoidRect: kpiBox,
      viewport: { w: 1440, h: 900 },
      popWidth: 380,
      popHeight: 265,
    });
    const popBottom = pos.top + 265;
    const overlapsKpiVertically = !(
      popBottom <= kpiBox.top - 8 || pos.top >= kpiBox.top + kpiBox.height + 8
    );
    expect(overlapsKpiVertically).toBe(false);
  });

  it('3) formatExplanationDisplay định dạng số >= 5 chữ số cạnh đồng/đ/VND và giữ nguyên năm/ngày/SĐT/mã đơn', () => {
    expect(
      formatExplanationDisplay(
        'Số tiền Phải chuyển hôm nay là 2955375 đồng, tổng đã biết 9851250đ và 14000 VND.'
      )
    ).toBe('Số tiền Phải chuyển hôm nay là 2.955.375 đồng, tổng đã biết 9.851.250đ và 14.000 VND.');

    expect(formatExplanationDisplay('Kế hoạch nhập hàng năm 2026, ngày 2026-11-30.')).toBe(
      'Kế hoạch nhập hàng năm 2026, ngày 2026-11-30.'
    );
    expect(formatExplanationDisplay('Mã đơn DH123456 đ, liên hệ 0912345678, đã có 2.955.375 đồng.')).toBe(
      'Mã đơn DH123456 đ, liên hệ 0912345678, đã có 2.955.375 đồng.'
    );

    const guardSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/lib/ai/explanation-guard.ts'),
      'utf8'
    );
    const verdictCardSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/batches/BatchVerdictCard.tsx'),
      'utf8'
    );
    const matrixSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/batches/ComparisonMatrix.tsx'),
      'utf8'
    );
    expect(guardSrc).not.toContain('formatExplanationDisplay');
    expect(verdictCardSrc).toContain('formatExplanationDisplay(');
    expect(matrixSrc).toContain('formatExplanationDisplay(');
  });

  it('4 & 5) BatchVerdictCard bỏ dòng lặp Tạm tính ở Giá vốn/Vốn chuẩn bị và hiển thị cơ sở giá vốn đã biết dưới ô lãi gộp', () => {
    const starterBatchInput = buildStarterBatchInput(new Date('2026-11-29T00:00:00Z'));
    const w = getDefaultWeightsForMode(starterBatchInput.procurement_mode);
    const batch: Batch = {
      id: 'b-q10',
      user_id: 'u-1',
      title: starterBatchInput.title,
      product_name: starterBatchInput.product_name,
      unit_label: starterBatchInput.unit_label ?? 'cái',
      procurement_mode: starterBatchInput.procurement_mode,
      target_quantity: starterBatchInput.target_quantity,
      usable_inventory: starterBatchInput.usable_inventory ?? 0,
      expected_selling_price: starterBatchInput.expected_selling_price ?? null,
      platform_fee_percent: starterBatchInput.platform_fee_percent ?? 0,
      target_profit_per_unit: starterBatchInput.target_profit_per_unit ?? null,
      contingency_percent: starterBatchInput.contingency_percent ?? null,
      selling_fee_lines: starterBatchInput.selling_fee_lines ?? [],
      max_deposit_budget: starterBatchInput.max_deposit_budget ?? null,
      required_delivery_date: starterBatchInput.required_delivery_date ?? null,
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
    };

    const starterQuotes: Quote[] = buildStarterQuoteInputs(
      batch.id,
      new Date('2026-11-29T00:00:00Z')
    ).map((qi, idx) => ({
      id: `q-${idx + 1}`,
      user_id: 'u-1',
      batch_id: batch.id,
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

    const ceilingCalc = calculateMaxAllowableLandedCost({
      sellingPrice: batch.expected_selling_price,
      platformFeePercent: batch.platform_fee_percent,
      sellingFeeLines: batch.selling_fee_lines,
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
        starterQuotes.map(toInput)
      )
    );
    const verdict = buildBatchVerdict({ batch, results, ceilingCalc });
    expect(verdict.metrics?.confirmedLandedCostPerUnit).toBe(70000);
    expect(verdict.metrics?.landedCostPerUnit).toBe(73500);
    expect(verdict.metrics?.unitGrossProfit).toBe(65000);

    const verdictCardSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/batches/BatchVerdictCard.tsx'),
      'utf8'
    );
    // Chỉ giữ 1 lần 'Tạm tính, chưa xác nhận' trên mỗi thẻ (2 tag vàng trên Giá vốn & Vốn tối đa + 2 dòng trên Lãi & Phải chuyển hôm nay = 4)
    const provisionalCount = (verdictCardSrc.match(/Tạm tính, chưa xác nhận/g) ?? []).length;
    expect(provisionalCount).toBe(4);
    expect(verdictCardSrc).toContain('Tính trên giá vốn đã biết');
    expect(verdictCardSrc).toContain('chưa gồm dự phòng');
  });
});
