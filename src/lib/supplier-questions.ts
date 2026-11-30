import type { CommercialRiskFlag, CounterpartyRole } from '@/lib/economics-engine';
import type { AiAmbiguity } from '@/types/database';

export type QuoteMessageLang = 'vi' | 'zh' | 'en';

export interface SupplierQuestionItem {
  id: string;
  label: string;
  question: string;
  sourceQuote: string | null;
  reason: string | null;
  severity?: 'low' | 'medium' | 'high';
}

const QUESTION_LABELS: Record<string, string> = {
  unit_price: 'Đơn giá',
  moq: 'MOQ (Số lượng tối thiểu)',
  shipping_fee: 'Phí giao hàng',
  shipping_status: 'Phí giao hàng',
  vat_percent: 'Thuế VAT',
  vat_status: 'Thuế VAT',
  deposit_percent: 'Tỷ lệ đặt cọc',
  deposit_base: 'Cơ sở tính cọc',
  estimated_delivery_date: 'Ngày giao hàng',
  delivery_status: 'Thời gian giao hàng',
  lead_time_days: 'Thời gian giao hàng',
  quoted_unit: 'Đơn vị báo giá',
  quoted_item_name: 'Mặt hàng báo giá',
  conversion_factor: 'Quy đổi đơn vị',
  price_basis: 'Điểm nhận giá',
  currency: 'Tiền tệ báo giá',
  fx_rate: 'Tỷ giá quy đổi',
  supplier_identity: 'Danh tính bên bán',
  payee_name: 'Tên người nhận tiền',
  tier_boundary: 'Mốc bậc giá',
  price_tiers: 'Bảng bậc giá',
  quote_valid_until: 'Hiệu lực báo giá',
  inspection_plan: 'Kiểm hàng',
  return_policy: 'Đổi trả',
  compensation_terms: 'Bồi thường',
  hidden_cost: 'Chi phí ẩn',
  deposit_ambiguity: 'Cơ sở tính cọc',
  deposit_risk: 'Rủi ro tiền cọc',
  deposit_terms: 'Điều khoản cọc',
  unclear_terms: 'Điều khoản chưa rõ',
  missing_info: 'Thông tin thiếu',
  shipping_risk: 'Phí vận chuyển',
  delivery_risk: 'Tiến độ giao hàng',
  quality_risk: 'Chất lượng hàng',
  validity_risk: 'Hiệu lực báo giá',
  ddp_scope: 'Phạm vi trọn gói',
  document_gap: 'Chứng từ đối chiếu',
};

export function getSupplierQuestionLabel(key: string): string {
  const norm = key.trim().toLowerCase();
  return QUESTION_LABELS[norm] ?? 'Điều khoản cần làm rõ';
}

export function normalizeQuoteLanguage(lang?: string | null): QuoteMessageLang {
  const norm = (lang ?? '').trim().toLowerCase();
  if (norm === 'zh' || norm.startsWith('zh-') || norm === 'cn' || norm === 'chinese') {
    return 'zh';
  }
  if (norm === 'en' || norm.startsWith('en-') || norm === 'english') {
    return 'en';
  }
  return 'vi';
}

function inferLabelFromQuestion(question: string): string {
  const q = question.toLowerCase();
  if (q.includes('vận chuyển') || q.includes('phí giao') || q.includes('cước')) return 'Phí giao hàng';
  if (q.includes('vat') || q.includes('thuế')) return 'Thuế VAT';
  if (q.includes('cọc') || q.includes('chuyển trước')) return 'Đặt cọc';
  if (q.includes('moq') || q.includes('tối thiểu')) return 'MOQ';
  if (q.includes('giao hàng') || q.includes('ngày')) return 'Thời gian giao hàng';
  if (q.includes('tỷ giá')) return 'Tỷ giá quy đổi';
  if (q.includes('quy đổi')) return 'Quy đổi đơn vị';
  if (q.includes('đơn giá')) return 'Đơn giá';
  return 'Cần xác nhận';
}

function normalizeForDedup(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildSupplierQuestionItems(input: {
  ambiguities?: AiAmbiguity[];
  riskFlags?: CommercialRiskFlag[];
  extraQuestions?: string[];
}): SupplierQuestionItem[] {
  const items: SupplierQuestionItem[] = [];
  const seenQuestions = new Set<string>();

  for (let i = 0; i < (input.ambiguities ?? []).length; i += 1) {
    const a = input.ambiguities![i];
    const question = (a.suggested_question || a.reason || '').trim();
    if (!question) continue;
    const key = normalizeForDedup(question);
    if (seenQuestions.has(key)) continue;
    seenQuestions.add(key);
    items.push({
      id: `amb-${i}-${a.field}`,
      label: getSupplierQuestionLabel(a.field),
      question,
      sourceQuote: a.source_quote?.trim() || null,
      reason: a.reason?.trim() || null,
    });
  }

  for (let i = 0; i < (input.riskFlags ?? []).length; i += 1) {
    const f = input.riskFlags![i];
    const question = (f.negotiation_tip || f.warning || '').trim();
    if (!question) continue;
    const key = normalizeForDedup(question);
    if (seenQuestions.has(key)) continue;
    seenQuestions.add(key);
    items.push({
      id: `flag-${i}-${f.category}`,
      label: getSupplierQuestionLabel(f.category),
      question,
      sourceQuote: f.source_quote?.trim() || null,
      reason: f.warning?.trim() || null,
      severity: f.severity,
    });
  }

  for (let i = 0; i < (input.extraQuestions ?? []).length; i += 1) {
    const rawQ = input.extraQuestions![i].trim();
    if (!rawQ) continue;
    const key = normalizeForDedup(rawQ);
    if (seenQuestions.has(key)) continue;
    seenQuestions.add(key);
    items.push({
      id: `extra-${i}`,
      label: inferLabelFromQuestion(rawQ),
      question: rawQ,
      sourceQuote: null,
      reason: null,
    });
  }

  return items;
}

export function buildFallbackSupplierMessage(input: {
  supplierName?: string | null;
  counterparty?: CounterpartyRole;
  quantity?: number | null;
  unitLabel?: string | null;
  questions: string[];
  targetLine?: string | null;
}): string {
  const cleanName = (input.supplierName ?? '').trim() || 'anh/chị';
  const rolePrefix =
    input.counterparty === 'carrier'
      ? `Chào bên vận chuyển ${cleanName}`
      : input.counterparty === 'buying_agent'
        ? `Chào bên mua hộ ${cleanName}`
        : `Chào ${cleanName}`;

  const cleanQty =
    typeof input.quantity === 'number' && Number.isFinite(input.quantity) && input.quantity > 0
      ? Math.floor(input.quantity)
      : null;
  const unit = (input.unitLabel ?? '').trim() || 'sản phẩm';
  const orderScope = cleanQty ? ` cho đơn ${cleanQty} ${unit}` : '';

  const cleanQuestions = input.questions
    .map((q) => q.trim())
    .filter((q) => q.length > 0);

  const extraLine = (input.targetLine ?? '').trim();
  const suffix = extraLine ? `\n${extraLine}` : '';

  if (cleanQuestions.length === 0) {
    return `${rolePrefix}, bên mình đã xem báo giá${orderScope}. Nhờ bạn xác nhận lại các điều khoản chính để bên mình lên đơn sớm nhé.${suffix}\nCảm ơn bạn nhiều!`;
  }

  const numbered = cleanQuestions.map((q, idx) => `${idx + 1}. ${q}`).join('\n');
  return `${rolePrefix}, bên mình đang rà soát báo giá${orderScope}. Để chốt phương án và đặt cọc sớm, nhờ bạn xác nhận giúp mình các điểm sau nhé:\n${numbered}${suffix}\nCảm ơn bạn nhiều!`;
}

/**
 * Quyết định nội dung bản nháp sau khi gọi AI:
 * - Nếu AI trả về nội dung hợp lệ -> dùng bản của AI.
 * - Nếu AI lỗi / 429 / tắt -> GIỮ NGUYÊN nội dung người dùng đang có (nếu có);
 *   chỉ tự dựng tin nhắn tiếng Việt đánh số 1, 2, 3 khi ô đang trống.
 */
export function resolveDraftAfterAiAttempt(input: {
  existingDraft: string;
  aiDraftMessage: string | null | undefined;
  fallbackDraft: string;
}): { text: string; usedFallback: boolean; preservedExisting: boolean } {
  const cleanAi = (input.aiDraftMessage ?? '').trim();
  if (cleanAi) {
    return { text: cleanAi, usedFallback: false, preservedExisting: false };
  }
  if (input.existingDraft.trim().length > 0) {
    return { text: input.existingDraft, usedFallback: true, preservedExisting: true };
  }
  return { text: input.fallbackDraft, usedFallback: true, preservedExisting: false };
}
