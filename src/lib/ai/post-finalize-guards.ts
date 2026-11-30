import { createHash } from 'node:crypto';
import type {
  IncidentClaimDraftOutput,
  PostFinalizeNoticeExtractionOutput,
  SettlementEffectiveFeeOutput,
} from '@/lib/ai/prompts';
import {
  applyShipmentEventIdempotent,
  calculateEffectiveSettlementFeeRates,
  type ReceiptTimelineInput,
  type SellingFeeLineInput,
  type ShipmentEventTimelineInput,
} from '@/lib/economics-engine';
import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';

export interface PendingNoticeEventProposal {
  proposalKind: 'shipment_event' | 'warehouse_receipt';
  shipmentId: string;
  eventType: PostFinalizeNoticeExtractionOutput['event_type'];
  reportedBy: string | null;
  eventDedupKey: string;
  expectedQty: number | null;
  receivedQty: number | null;
  missingQty: number | null;
  damagedQty: number | null;
  usableQty: number | null;
  certainty: PostFinalizeNoticeExtractionOutput['certainty'];
  sourceRef: string | null;
  question: string | null;
  confirmedByUser: false;
  appliedToInventory: false;
  autoWritten: false;
  duplicateBlocked: boolean;
  duplicateReason: string | null;
  canConfirmWrite: boolean;
}

function buildDeterministicNoticeKey(noticeText: string, eventType: string): string {
  const normalized = noticeText.trim().toLowerCase().replace(/\s+/g, ' ');
  const digest = createHash('sha256')
    .update(`${eventType}:${normalized}`)
    .digest('hex')
    .slice(0, 14);
  return `notice-${eventType}-${digest}`;
}

/**
 * Mục 2.7: Tạo đề xuất sự kiện/phiếu kho từ kết quả AI đọc thông báo hãng/kho.
 * Luôn ở trạng thái chưa duyệt (`confirmedByUser: false`, `autoWritten: false`) và kiểm trùng theo `event_dedup_key`.
 */
export function buildPendingNoticeEventProposal(input: {
  shipmentId: string;
  noticeText: string;
  aiOutput: PostFinalizeNoticeExtractionOutput;
  existingEvents: ReadonlyArray<ShipmentEventTimelineInput>;
  existingReceipts: ReadonlyArray<ReceiptTimelineInput>;
}): PendingNoticeEventProposal {
  const rawKey = (input.aiOutput.event_dedup_key ?? '').trim();
  const eventDedupKey = rawKey || buildDeterministicNoticeKey(input.noticeText, input.aiOutput.event_type);

  const eventDupCheck = applyShipmentEventIdempotent({
    existingEvents: input.existingEvents,
    incomingEvent: {
      shipmentId: input.shipmentId,
      eventDedupKey,
      eventType: input.aiOutput.event_type,
    },
  });

  const receiptDuplicate = (input.existingReceipts ?? []).some(
    (r) => (r.eventDedupKey ?? '').trim() === eventDedupKey
  );

  const duplicateBlocked = eventDupCheck.duplicateBlocked || receiptDuplicate;
  const duplicateReason = duplicateBlocked
    ? eventDupCheck.reason ??
      `Thông báo có khóa chống trùng "${eventDedupKey}" đã được ghi nhận trong phiếu kho trước đó.`
    : null;

  return {
    proposalKind: input.aiOutput.proposal_kind,
    shipmentId: input.shipmentId,
    eventType: input.aiOutput.event_type,
    reportedBy: input.aiOutput.reported_by,
    eventDedupKey,
    expectedQty: input.aiOutput.expected_qty,
    receivedQty: input.aiOutput.received_qty,
    missingQty: input.aiOutput.missing_qty,
    damagedQty: input.aiOutput.damaged_qty,
    usableQty: input.aiOutput.usable_qty,
    certainty: input.aiOutput.certainty,
    sourceRef: input.aiOutput.source_ref,
    question: input.aiOutput.question,
    confirmedByUser: false,
    appliedToInventory: false,
    autoWritten: false,
    duplicateBlocked,
    duplicateReason,
    canConfirmWrite: !duplicateBlocked && Boolean(input.shipmentId),
  };
}

export interface SettlementEffectiveFeeAdvisory {
  autoApplied: false;
  advisoryOnly: true;
  extracted: SettlementEffectiveFeeOutput;
  grossOrderBase: number | null;
  effectiveCommissionRateOnGrossPercent: number | null;
  effectiveTotalDeductionRateOnGrossPercent: number | null;
  commissionGapFromSettingPercent: number | null;
  question: string | null;
  suggestedFeeLines: SellingFeeLineInput[];
}

/**
 * Mục 2.7: Đưa số thô do AI trích từ ảnh quyết toán vào engine tính phí hiệu dụng
 * và tạo gợi ý cập nhật bộ phí ở trạng thái unconfirmed (`autoApplied: false`).
 */
export function evaluateSettlementEffectiveFeesFromAi(input: {
  aiOutput: SettlementEffectiveFeeOutput;
}): SettlementEffectiveFeeAdvisory {
  const ai = input.aiOutput;
  const rates = calculateEffectiveSettlementFeeRates({
    customerPaidAmount: ai.customer_paid_amount,
    platformSubsidyAmount: ai.platform_subsidy_amount,
    settlementAmount: ai.settlement_amount,
    commissionSettingPercent: ai.commission_setting_percent,
    commissionDisplayedPercent: ai.commission_displayed_percent,
    commissionActualAmount: ai.commission_actual_amount,
    adsCostAmount: ai.ads_cost_amount,
    otherPlatformFeesAmount: ai.other_platform_fees_amount,
  });

  const suggestedFeeLines: SellingFeeLineInput[] = [];
  if (rates.effectiveCommissionRateOnGrossPercent !== null) {
    suggestedFeeLines.push({
      id: `adv-comm-${Date.now()}`,
      label: `Hoa hồng hiệu dụng thực tế từ sao kê${ai.order_ref ? ` (${ai.order_ref})` : ''}`,
      basis: 'customer_paid',
      ratePercent: rates.effectiveCommissionRateOnGrossPercent,
      payer: 'shop',
      status: 'unconfirmed',
      sourceRef: ai.source_ref ?? 'Gợi ý từ ảnh quyết toán',
    });
  }

  return {
    autoApplied: false,
    advisoryOnly: true,
    extracted: ai,
    grossOrderBase: rates.grossOrderBase,
    effectiveCommissionRateOnGrossPercent: rates.effectiveCommissionRateOnGrossPercent,
    effectiveTotalDeductionRateOnGrossPercent: rates.effectiveTotalDeductionRateOnGrossPercent,
    commissionGapFromSettingPercent: rates.commissionGapFromSettingPercent,
    question: ai.question ?? rates.question,
    suggestedFeeLines,
  };
}

export interface SafeIncidentClaimDraft {
  autoSent: false;
  targetCounterparty: IncidentClaimDraftOutput['target_counterparty'];
  subject: string;
  messageVi: string;
  citedCommittedTerms: string[];
  questionsToAsk: string[];
}

/**
 * Mục 2.7 & Luật E/F: Lọc bỏ thông tin riêng/STK khỏi bản nháp khiếu nại AI tạo và đảm bảo không tự gửi.
 */
export function sanitizeIncidentClaimDraft(input: {
  aiOutput: IncidentClaimDraftOutput;
}): SafeIncidentClaimDraft {
  return {
    autoSent: false,
    targetCounterparty: input.aiOutput.target_counterparty,
    subject: sanitizePIIBeforeAI(input.aiOutput.subject).sanitizedText,
    messageVi: sanitizePIIBeforeAI(input.aiOutput.message_vi).sanitizedText,
    citedCommittedTerms: (input.aiOutput.cited_committed_terms ?? []).map(
      (t) => sanitizePIIBeforeAI(t).sanitizedText
    ),
    questionsToAsk: (input.aiOutput.questions_to_ask ?? []).map(
      (q) => sanitizePIIBeforeAI(q).sanitizedText
    ),
  };
}
