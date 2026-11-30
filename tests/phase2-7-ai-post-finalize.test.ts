import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildPendingNoticeEventProposal,
  evaluateSettlementEffectiveFeesFromAi,
  sanitizeIncidentClaimDraft,
} from '../src/lib/ai/post-finalize-guards';
import { calculateEffectiveSettlementFeeRates } from '../src/lib/economics-engine';

describe('Phase 2.7 — AI sau chốt: Đề xuất sự kiện có khóa chống trùng, đọc ảnh quyết toán gợi ý bộ phí, soạn khiếu nại sự cố', () => {
  it('AI đọc thông báo hãng/kho -> chỉ đề xuất confirmedByUser=false (autoWritten=false), chạy lại cùng thông báo bị chặn bởi eventDedupKey', () => {
    const firstProposal = buildPendingNoticeEventProposal({
      shipmentId: 'ship-1',
      noticeText: 'Kho xác nhận đã nhập 95 cái dùng được, thiếu 5 cái từ kiện VN-9988',
      aiOutput: {
        proposal_kind: 'warehouse_receipt',
        event_type: 'warehouse_confirmed',
        reported_by: 'Kho HN',
        event_dedup_key: 'wh-vn9988-20261126',
        expected_qty: 100,
        received_qty: 95,
        missing_qty: 5,
        damaged_qty: 0,
        usable_qty: 95,
        certainty: 'direct',
        source_ref: 'Tin nhắn Kho HN 26/11',
        question: null,
      },
      existingEvents: [],
      existingReceipts: [],
    });

    expect(firstProposal.confirmedByUser).toBe(false);
    expect(firstProposal.autoWritten).toBe(false);
    expect(firstProposal.canConfirmWrite).toBe(true);
    expect(firstProposal.duplicateBlocked).toBe(false);
    expect(firstProposal.eventDedupKey).toBe('wh-vn9988-20261126');

    // Chạy lại cùng thông báo (eventDedupKey đã có trong receipts hoặc shipment_events) -> chặn ghi trùng!
    const rerunBlocked = buildPendingNoticeEventProposal({
      shipmentId: 'ship-1',
      noticeText: 'Kho xác nhận đã nhập 95 cái dùng được, thiếu 5 cái từ kiện VN-9988',
      aiOutput: {
        proposal_kind: 'warehouse_receipt',
        event_type: 'warehouse_confirmed',
        reported_by: 'Kho HN',
        event_dedup_key: 'wh-vn9988-20261126',
        expected_qty: 100,
        received_qty: 95,
        missing_qty: 5,
        damaged_qty: 0,
        usable_qty: 95,
        certainty: 'direct',
        source_ref: 'Tin nhắn Kho HN 26/11',
        question: null,
      },
      existingEvents: [],
      existingReceipts: [
        {
          id: 'rec-existing',
          shipmentId: 'ship-1',
          eventDedupKey: 'wh-vn9988-20261126',
          expectedQty: 100,
          receivedQty: 95,
          missingQty: 5,
          damagedQty: 0,
          usableQty: 95,
          confirmedByUser: true,
        },
      ],
    });

    expect(rerunBlocked.duplicateBlocked).toBe(true);
    expect(rerunBlocked.canConfirmWrite).toBe(false);
    expect(rerunBlocked.autoWritten).toBe(false);
  });

  it('AI đọc ảnh quyết toán -> engine tính phí hiệu dụng và chỉ gợi ý cập nhật bộ phí (autoApplied=false, không tự sửa procurement_batches)', () => {
    const engineCheck = calculateEffectiveSettlementFeeRates({
      customerPaidAmount: 100_000,
      platformSubsidyAmount: 20_000,
      settlementAmount: 98_200,
      commissionSettingPercent: 7,
      commissionDisplayedPercent: 14,
      commissionActualAmount: 16_800,
      adsCostAmount: 5_000,
      otherPlatformFeesAmount: 0,
    });

    // 16_800 / 120_000 = 14%
    expect(engineCheck.effectiveCommissionRateOnGrossPercent).toBe(14);
    expect(engineCheck.effectiveTotalDeductionRateOnGrossPercent).toBe(18.17);

    const advisory = evaluateSettlementEffectiveFeesFromAi({
      aiOutput: {
        order_ref: 'ORD-27',
        customer_paid_amount: 100_000,
        platform_subsidy_amount: 20_000,
        settlement_amount: 98_200,
        commission_setting_percent: 7,
        commission_displayed_percent: 14,
        commission_actual_amount: 16_800,
        ads_cost_amount: 5_000,
        other_platform_fees_amount: 0,
        source_ref: 'Ảnh quyết toán Shopee đã che',
        certainty: 'direct',
        question: null,
      },
    });

    expect(advisory.autoApplied).toBe(false);
    expect(advisory.advisoryOnly).toBe(true);
    expect(advisory.effectiveCommissionRateOnGrossPercent).toBe(14);
    expect(advisory.suggestedFeeLines.length).toBeGreaterThan(0);
    expect(advisory.suggestedFeeLines[0].status).toBe('unconfirmed');
  });

  it('AI soạn tin khiếu nại từ hồ sơ sự cố -> autoSent=false, lọc sạch SĐT/STK nếu có và không chứa số tài khoản', () => {
    const draft = sanitizeIncidentClaimDraft({
      aiOutput: {
        target_counterparty: 'carrier',
        subject: 'Yêu cầu đối chiếu kiện vận đơn GHN-991 bị thiếu 5 thùng',
        message_vi:
          'Kính gửi đơn vị vận chuyển, theo cam kết tại phụ lục v2, vui lòng chuyển bồi thường về STK 19033445566778 hoặc gọi 0912345678.',
        cited_committed_terms: ['Đền 100% giá trị khai báo trên phụ lục v2'],
        questions_to_ask: ['Vui lòng gửi biên bản cân lại tại kho trung chuyển'],
      },
    });

    expect(draft.autoSent).toBe(false);
    expect(draft.messageVi).not.toContain('19033445566778');
    expect(draft.messageVi).not.toContain('0912345678');
    expect(draft.citedCommittedTerms).toHaveLength(1);
  });

  it('API /api/ai-assist và prompts.ts khai báo đủ 3 tác vụ AI của Phase 2 và yêu cầu ảnh quyết toán đã che PII trên trình duyệt', () => {
    const promptsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/ai/prompts.ts'),
      'utf8'
    );
    expect(promptsSrc).toContain('CARRIER_WAREHOUSE_NOTICE_PROMPT');
    expect(promptsSrc).toContain('SETTLEMENT_EFFECTIVE_FEE_PROMPT');
    expect(promptsSrc).toContain('INCIDENT_CLAIM_DRAFT_PROMPT');

    const routeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/api/ai-assist/route.ts'),
      'utf8'
    );
    expect(routeSrc).toContain('parse_post_finalize_notice');
    expect(routeSrc).toContain('extract_settlement_effective_fees');
    expect(routeSrc).toContain('draft_incident_claim');
    expect(routeSrc).toContain('redactedInBrowser');
  });
});
