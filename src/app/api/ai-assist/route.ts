import { NextResponse } from 'next/server';
import {
  checkBatchQuotesComparability,
  verifyAiComparabilityWarnings,
  type QuoteComparabilityInput,
} from '@/lib/ai/comparability-guard';
import {
  filterConfirmedCommitmentsForQa,
  sanitizeExtractedCommitments,
  verifyCommitmentQaAnswer,
  type ConfirmedCommitmentRecord,
} from '@/lib/ai/commitment-guard';
import { executeStructuredAiTask } from '@/lib/ai/gateway';
import { verifyAiExplanation } from '@/lib/ai/explanation-guard';
import { validateNaturalLanguageQuickParams } from '@/lib/ai/nl-parser';
import {
  COMMITMENT_EXTRACTION_PROMPT,
  COMMITMENT_QA_PROMPT,
  CARRIER_WAREHOUSE_NOTICE_PROMPT,
  COMPARABILITY_CHECK_PROMPT,
  COUNTERPARTY_MESSAGE_PROMPT,
  EXPLANATION_PROMPT,
  INCIDENT_CLAIM_DRAFT_PROMPT,
  NL_QUICK_INPUT_PROMPT,
  SETTLEMENT_EFFECTIVE_FEE_PROMPT,
} from '@/lib/ai/prompts';
import {
  buildPendingNoticeEventProposal,
  evaluateSettlementEffectiveFeesFromAi,
  sanitizeIncidentClaimDraft,
} from '@/lib/ai/post-finalize-guards';
import type {
  QuoteEvaluationResult,
  ReceiptTimelineInput,
  ShipmentEventTimelineInput,
} from '@/lib/economics-engine';
import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const task = typeof body.task === 'string' ? body.task : '';

  if (task === 'explain') {
    const evaluation = body.evaluation as QuoteEvaluationResult | undefined;
    const maxCashToday =
      typeof body.maxCashToday === 'number' && Number.isFinite(body.maxCashToday)
        ? body.maxCashToday
        : null;
    if (!evaluation || !evaluation.quoteId) {
      return NextResponse.json({ error: 'Thiếu dữ liệu phương án để giải thích.' }, { status: 400 });
    }

    const sanitizedPayload = sanitizePIIBeforeAI(
      JSON.stringify({
        supplierName: evaluation.supplierName,
        effectiveQuantity: evaluation.effectiveQuantity,
        cashRequiredToday: evaluation.cashRequiredToday,
        maxCashToday,
        capDelta: evaluation.capDelta,
        totalKnownCost: evaluation.totalKnownCost,
        landedCostPerUnit: evaluation.landedCostPerUnit,
        remainingPayableLater: evaluation.remainingPayableLater,
        missingItems: evaluation.missingItems,
        depositVariants: evaluation.depositVariants,
      })
    );

    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: EXPLANATION_PROMPT,
      userText: `Giải thích số liệu đầu ra từ bộ tính:\n${sanitizedPayload.sanitizedText}`,
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    const checked = verifyAiExplanation({
      aiText: outcome.data.explanation_text,
      evaluation,
      maxCashToday,
    });

    return NextResponse.json({
      explanation: checked,
    });
  }

  if (task === 'draft_message') {
    const counterparty =
      body.counterparty === 'carrier' || body.counterparty === 'buying_agent'
        ? body.counterparty
        : 'supplier';
    const targetLanguage =
      body.targetLanguage === 'zh' || body.targetLanguage === 'en' ? body.targetLanguage : 'vi';
    const counterpartyName = sanitizePIIBeforeAI(
      typeof body.counterpartyName === 'string' ? body.counterpartyName : 'Nhà cung cấp'
    ).sanitizedText;
    const questions = Array.isArray(body.questions)
      ? body.questions
          .filter((q: unknown): q is string => typeof q === 'string' && q.trim() !== '')
          .map((q: string) => sanitizePIIBeforeAI(q).sanitizedText)
      : [];
    const quantity = typeof body.quantity === 'number' && Number.isFinite(body.quantity) ? body.quantity : 0;
    const unitLabel = typeof body.unitLabel === 'string' ? body.unitLabel : 'sản phẩm';

    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: COUNTERPARTY_MESSAGE_PROMPT,
      userText: JSON.stringify({
        counterparty,
        counterparty_name: counterpartyName,
        target_language: targetLanguage,
        quantity,
        unit_label: unitLabel,
        questions,
      }),
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    return NextResponse.json({
      draftMessage: outcome.data.draft_message,
      targetLanguage: outcome.data.target_language,
    });
  }

  if (task === 'parse_nl') {
    const rawSentence = typeof body.sentence === 'string' ? body.sentence.trim() : '';
    if (!rawSentence) {
      return NextResponse.json({ error: 'Vui lòng nhập câu mô tả nhu cầu trước khi gửi AI.' }, { status: 400 });
    }

    const sanitized = sanitizePIIBeforeAI(rawSentence);
    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: NL_QUICK_INPUT_PROMPT,
      userText: sanitized.sanitizedText,
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    const validated = validateNaturalLanguageQuickParams(outcome.data);
    return NextResponse.json({
      parsed: validated,
    });
  }

  if (task === 'extract_commitments') {
    const chatText = typeof body.chatText === 'string' ? body.chatText.trim() : '';
    if (!chatText) {
      return NextResponse.json(
        { error: 'Vui lòng dán lịch sử trao đổi trước khi trích cam kết.' },
        { status: 400 }
      );
    }

    const sanitizedChat = sanitizePIIBeforeAI(chatText);
    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: COMMITMENT_EXTRACTION_PROMPT,
      userText: sanitizedChat.sanitizedText,
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    const proposals = sanitizeExtractedCommitments(outcome.data.proposals ?? []);
    return NextResponse.json({
      proposals,
      promptVersion: outcome.meta.promptVersion,
    });
  }

  if (task === 'ask_commitments') {
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      return NextResponse.json(
        { error: 'Hãy nhập câu hỏi cần tra cứu trong Sổ cam kết.' },
        { status: 400 }
      );
    }

    const rawCommitments = Array.isArray(body.commitments)
      ? (body.commitments as ConfirmedCommitmentRecord[])
      : [];
    const { confirmed, emptyAnswer } = filterConfirmedCommitmentsForQa(rawCommitments);
    if (emptyAnswer) {
      return NextResponse.json({
        qaResult: {
          found: false,
          answerText: emptyAnswer,
          citations: [],
        },
      });
    }

    const sanitizedQuestion = sanitizePIIBeforeAI(question).sanitizedText;
    const confirmedContext = confirmed.map((c) => ({
      id: c.id,
      category: c.category,
      title: c.title,
      commitment_text: sanitizePIIBeforeAI(c.commitment_text).sanitizedText,
      source_ref: c.source_ref ? sanitizePIIBeforeAI(c.source_ref).sanitizedText : null,
      counterparty_name: c.counterparty_name,
      confirmed_at: c.confirmed_at,
    }));

    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: COMMITMENT_QA_PROMPT,
      userText: JSON.stringify({
        question: sanitizedQuestion,
        confirmed_commitments: confirmedContext,
      }),
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    const qaResult = verifyCommitmentQaAnswer({
      aiAnswer: outcome.data,
      confirmedCommitments: confirmed,
    });

    return NextResponse.json({
      qaResult,
      promptVersion: outcome.meta.promptVersion,
    });
  }

  if (task === 'check_comparability') {
    const rawQuotes = Array.isArray(body.quotes)
      ? (body.quotes as QuoteComparabilityInput[])
      : [];
    if (rawQuotes.length < 2) {
      return NextResponse.json(
        { error: 'Cần ít nhất 2 báo giá để kiểm tra xem có so sánh ngang hàng được hay không.' },
        { status: 400 }
      );
    }

    const codeCheck = checkBatchQuotesComparability(rawQuotes);
    const sanitizedForAi = rawQuotes.map((q) => ({
      id: q.id,
      supplier_name: sanitizePIIBeforeAI(q.supplier_name ?? '').sanitizedText,
      quoted_item_name: q.quoted_item_name
        ? sanitizePIIBeforeAI(q.quoted_item_name).sanitizedText
        : null,
      quoted_unit: q.quoted_unit ?? null,
      conversion_factor: q.conversion_factor ?? null,
      price_basis: q.price_basis ?? 'unknown',
      raw_source_text: q.raw_source_text
        ? sanitizePIIBeforeAI(q.raw_source_text).sanitizedText
        : null,
      translated_text: q.translated_text
        ? sanitizePIIBeforeAI(q.translated_text).sanitizedText
        : null,
      user_notes: q.user_notes ? sanitizePIIBeforeAI(q.user_notes).sanitizedText : null,
    }));

    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: COMPARABILITY_CHECK_PROMPT,
      userText: JSON.stringify(sanitizedForAi),
    });

    if (!outcome.ok) {
      return NextResponse.json(
        {
          error: outcome.userMessage,
          code: outcome.code,
          codeWarnings: codeCheck.warnings,
          retainedQuoteIds: codeCheck.retainedQuoteIds,
        },
        { status: outcome.httpStatus }
      );
    }

    const aiVerified = verifyAiComparabilityWarnings({
      aiWarnings: outcome.data.warnings ?? [],
      quotes: rawQuotes,
    });

    return NextResponse.json({
      codeWarnings: codeCheck.warnings,
      aiWarnings: aiVerified.warnings,
      retainedQuoteIds: aiVerified.retainedQuoteIds,
      promptVersion: outcome.meta.promptVersion,
    });
  }

  if (task === 'parse_post_finalize_notice') {
    const rawNotice = typeof body.noticeText === 'string' ? body.noticeText.trim() : '';
    const shipmentId = typeof body.shipmentId === 'string' ? body.shipmentId.trim() : '';
    if (!rawNotice || !shipmentId) {
      return NextResponse.json(
        { error: 'Cần chọn kiện hàng và dán nội dung thông báo hãng/kho để AI đề xuất sự kiện.' },
        { status: 400 }
      );
    }

    const sanitizedNotice = sanitizePIIBeforeAI(rawNotice).sanitizedText;
    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: CARRIER_WAREHOUSE_NOTICE_PROMPT,
      userText: sanitizedNotice,
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    const proposal = buildPendingNoticeEventProposal({
      shipmentId,
      noticeText: sanitizedNotice,
      aiOutput: outcome.data,
      existingEvents: Array.isArray(body.existingEvents)
        ? (body.existingEvents as ShipmentEventTimelineInput[])
        : [],
      existingReceipts: Array.isArray(body.existingReceipts)
        ? (body.existingReceipts as ReceiptTimelineInput[])
        : [],
    });

    return NextResponse.json({
      proposal,
      promptVersion: outcome.meta.promptVersion,
    });
  }

  if (task === 'extract_settlement_effective_fees') {
    const attachment = body.file as
      | { base64?: string; mimeType?: string; redactedInBrowser?: boolean }
      | undefined;
    const rawText = typeof body.settlementText === 'string' ? body.settlementText.trim() : '';

    if (attachment?.base64 && attachment.redactedInBrowser !== true) {
      return NextResponse.json(
        {
          error:
            'Ảnh sao kê quyết toán bắt buộc phải che thông tin cá nhân trên trình duyệt (redactedInBrowser) trước khi gửi AI.',
        },
        { status: 400 }
      );
    }

    if (!attachment?.base64 && !rawText) {
      return NextResponse.json(
        { error: 'Cần ảnh quyết toán đã che hoặc nội dung sao kê để đọc phí hiệu dụng.' },
        { status: 400 }
      );
    }

    const sanitizedText = rawText ? sanitizePIIBeforeAI(rawText).sanitizedText : 'Đọc ảnh quyết toán đã che PII.';
    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: SETTLEMENT_EFFECTIVE_FEE_PROMPT,
      userText: sanitizedText,
      file:
        attachment?.base64 && attachment.mimeType
          ? { base64: attachment.base64, mimeType: attachment.mimeType }
          : undefined,
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    const advisory = evaluateSettlementEffectiveFeesFromAi({ aiOutput: outcome.data });
    return NextResponse.json({
      advisory,
      promptVersion: outcome.meta.promptVersion,
    });
  }

  if (task === 'draft_incident_claim') {
    const incidentTitle =
      typeof body.incidentTitle === 'string' ? sanitizePIIBeforeAI(body.incidentTitle).sanitizedText : '';
    const targetCounterparty =
      typeof body.targetCounterparty === 'string' ? body.targetCounterparty : 'carrier';
    if (!incidentTitle.trim()) {
      return NextResponse.json(
        { error: 'Thiếu thông tin hồ sơ sự cố để soạn tin khiếu nại.' },
        { status: 400 }
      );
    }

    const sanitizedContext = sanitizePIIBeforeAI(
      JSON.stringify({
        target_counterparty: targetCounterparty,
        incident_title: incidentTitle,
        source_kind: body.sourceKind ?? 'shipment',
        tracking_code: body.trackingCode ?? null,
        missing_or_damaged_qty: body.missingOrDamagedQty ?? null,
        actual_extra_cost: body.actualExtraCost ?? null,
        carrier_offered_amount: body.carrierOfferedAmount ?? null,
        shop_accepted_amount: body.shopAcceptedAmount ?? null,
        committed_terms_snapshot: Array.isArray(body.committedTermsSnapshot)
          ? body.committedTermsSnapshot
          : [],
      })
    ).sanitizedText;

    const outcome = await executeStructuredAiTask({
      supabase: supabase as never,
      userId: user.id,
      prompt: INCIDENT_CLAIM_DRAFT_PROMPT,
      userText: sanitizedContext,
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.userMessage, code: outcome.code },
        { status: outcome.httpStatus }
      );
    }

    const draft = sanitizeIncidentClaimDraft({ aiOutput: outcome.data });
    return NextResponse.json({
      draft,
      promptVersion: outcome.meta.promptVersion,
    });
  }

  return NextResponse.json({ error: 'Yêu cầu tác vụ AI không hợp lệ.' }, { status: 400 });
}
