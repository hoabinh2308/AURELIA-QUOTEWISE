import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';
import type { CommitmentProposalItem, CommitmentQaOutput } from './prompts';
import type { CommitmentCategory } from '@/types/database';

const VALID_CATEGORIES = new Set<CommitmentCategory>([
  'insurance',
  'declared_value',
  'max_compensation',
  'return_policy',
  'deposit_penalty',
]);

export interface SanitizedCommitmentProposal extends CommitmentProposalItem {
  confirmed_by_user: false;
}

/**
 * Chuẩn hóa đề xuất cam kết do AI trích từ lịch sử chat:
 * - Bắt buộc confirmed_by_user = false (AI không tự xác nhận thay người dùng).
 * - Che thông tin riêng tư (SĐT, Email, STK) trước khi hiển thị/lưu.
 */
export function sanitizeExtractedCommitments(
  proposals: ReadonlyArray<CommitmentProposalItem>
): SanitizedCommitmentProposal[] {
  const result: SanitizedCommitmentProposal[] = [];

  for (const item of proposals ?? []) {
    if (!VALID_CATEGORIES.has(item.category)) continue;
    const cleanTitle = sanitizePIIBeforeAI(item.title ?? '').sanitizedText.trim();
    const cleanBody = sanitizePIIBeforeAI(item.commitment_text ?? '').sanitizedText.trim();
    const cleanSource = sanitizePIIBeforeAI(item.source_ref ?? '').sanitizedText.trim();
    const cleanCounterparty = item.counterparty_name
      ? sanitizePIIBeforeAI(item.counterparty_name).sanitizedText.trim()
      : null;

    if (!cleanTitle || !cleanBody) continue;

    result.push({
      category: item.category,
      title: cleanTitle,
      commitment_text: cleanBody,
      numeric_limit:
        typeof item.numeric_limit === 'number' &&
        Number.isFinite(item.numeric_limit) &&
        item.numeric_limit >= 0
          ? item.numeric_limit
          : null,
      currency: item.currency ? item.currency.trim() : null,
      counterparty_name: cleanCounterparty,
      source_ref: cleanSource || 'Trích từ lịch sử chat',
      certainty:
        item.certainty === 'direct' || item.certainty === 'inferred'
          ? item.certainty
          : 'inferred',
      confirmed_by_user: false,
    });
  }

  return result;
}

export interface ConfirmedCommitmentRecord {
  id: string;
  category: CommitmentCategory;
  title: string;
  commitment_text: string;
  source_ref: string | null;
  counterparty_name: string | null;
  confirmed_by_user: boolean;
  confirmed_at: string | null;
}

/**
 * Lọc tuyệt đối CHỈ những cam kết đã được người dùng xác nhận vào bộ trả lời Q&A.
 */
export function filterConfirmedCommitmentsForQa(
  commitments: ReadonlyArray<ConfirmedCommitmentRecord>
): {
  confirmed: ConfirmedCommitmentRecord[];
  emptyAnswer: string | null;
} {
  const confirmed = (commitments ?? []).filter((c) => c.confirmed_by_user === true);
  if (confirmed.length === 0) {
    return {
      confirmed: [],
      emptyAnswer:
        'Chưa có cam kết nào được người dùng xác nhận trong sổ cam kết cho đợt này — chưa đủ căn cứ để trả lời.',
    };
  }
  return { confirmed, emptyAnswer: null };
}

export interface VerifiedCommitmentQaResult {
  found: boolean;
  answerText: string;
  citations: Array<{
    id: string;
    title: string;
    category: CommitmentCategory;
    source_ref: string | null;
    counterparty_name: string | null;
    confirmed_at: string | null;
  }>;
}

/**
 * Kiểm chứng đầu ra Q&A cam kết [AI 8]:
 * Mọi cited_commitment_ids bắt buộc phải tồn tại trong danh sách đã xác nhận;
 * không để AI dẫn ID nháp hoặc bịa nguồn không có thật.
 */
export function verifyCommitmentQaAnswer(params: {
  aiAnswer: CommitmentQaOutput;
  confirmedCommitments: ReadonlyArray<ConfirmedCommitmentRecord>;
}): VerifiedCommitmentQaResult {
  const byId = new Map(params.confirmedCommitments.map((c) => [c.id, c]));
  const validCitations = (params.aiAnswer.cited_commitment_ids ?? [])
    .map((id) => byId.get(id))
    .filter((item): item is ConfirmedCommitmentRecord => Boolean(item));

  if (!params.aiAnswer.found || validCitations.length === 0) {
    return {
      found: false,
      answerText:
        'Chưa có cam kết đã xác nhận nào trong sổ khớp với câu hỏi này. Hãy kiểm tra lại chứng từ gốc hoặc bổ sung cam kết đã xác nhận.',
      citations: [],
    };
  }

  const cleanAnswerText = params.aiAnswer.answer_text
    .trim()
    .replace(/\btheo\s+source_ref\s*:/gi, 'theo nguồn đã xác nhận:')
    .replace(/\bsource_ref\s*:/gi, 'nguồn đã xác nhận:');

  return {
    found: true,
    answerText: cleanAnswerText,
    citations: validCitations.map((c) => ({
      id: c.id,
      title: c.title,
      category: c.category,
      source_ref: c.source_ref,
      counterparty_name: c.counterparty_name,
      confirmed_at: c.confirmed_at,
    })),
  };
}
