'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MessageSquareText,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { CommercialRiskFlag, CounterpartyRole } from '@/lib/economics-engine';
import {
  buildFallbackSupplierMessage,
  buildSupplierQuestionItems,
  normalizeQuoteLanguage,
  resolveDraftAfterAiAttempt,
  type QuoteMessageLang,
} from '@/lib/supplier-questions';
import type { AiAmbiguity } from '@/types/database';

const LANG_OPTIONS: Array<{ value: QuoteMessageLang; label: string; title: string }> = [
  { value: 'vi', label: 'VI', title: 'Tiếng Việt' },
  { value: 'zh', label: 'ZH', title: 'Tiếng Trung' },
  { value: 'en', label: 'EN', title: 'Tiếng Anh' },
];

export interface SupplierQuestionsChecklistProps {
  supplierName: string;
  defaultLanguage?: string | null;
  counterparty?: CounterpartyRole;
  quantity?: number | null;
  unitLabel?: string | null;
  ambiguities?: AiAmbiguity[];
  riskFlags?: CommercialRiskFlag[];
  extraQuestions?: string[];
  targetLine?: string | null;
  alwaysShowDraft?: boolean;
  initialDraft?: string;
  externalAppendTrigger?: { id: number; text: string } | null;
  headerExtra?: React.ReactNode;
  footerExtra?: React.ReactNode;
}

export default function SupplierQuestionsChecklist({
  supplierName,
  defaultLanguage,
  counterparty = 'supplier',
  quantity = null,
  unitLabel = 'cái',
  ambiguities,
  riskFlags,
  extraQuestions,
  targetLine,
  alwaysShowDraft = false,
  initialDraft = '',
  externalAppendTrigger = null,
  headerExtra,
  footerExtra,
}: SupplierQuestionsChecklistProps) {
  const items = useMemo(
    () =>
      buildSupplierQuestionItems({
        ambiguities,
        riskFlags,
        extraQuestions,
      }),
    [ambiguities, riskFlags, extraQuestions]
  );

  const [resolvedIds, setResolvedIds] = useState<Record<string, boolean>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [targetLang, setTargetLang] = useState<QuoteMessageLang>(() =>
    normalizeQuoteLanguage(defaultLanguage)
  );
  const [draftText, setDraftText] = useState<string>(initialDraft);
  const [showDraftBox, setShowDraftBox] = useState<boolean>(
    alwaysShowDraft || initialDraft.trim().length > 0
  );
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastAppendIdRef = useRef<number>(0);

  useEffect(() => {
    setTargetLang(normalizeQuoteLanguage(defaultLanguage));
  }, [defaultLanguage]);

  useEffect(() => {
    if (
      externalAppendTrigger &&
      externalAppendTrigger.id !== lastAppendIdRef.current &&
      externalAppendTrigger.text
    ) {
      lastAppendIdRef.current = externalAppendTrigger.id;
      setShowDraftBox(true);
      setDraftText((prev) => {
        const base =
          prev.trim().length > 0
            ? prev
            : buildFallbackSupplierMessage({
                supplierName,
                counterparty,
                quantity,
                unitLabel,
                questions: items.filter((it) => !resolvedIds[it.id]).map((it) => it.question),
                targetLine,
              });
        return `${base}\n\n${externalAppendTrigger.text}`;
      });
    }
  }, [
    externalAppendTrigger,
    supplierName,
    counterparty,
    quantity,
    unitLabel,
    items,
    resolvedIds,
    targetLine,
  ]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(108, el.scrollHeight)}px`;
  }, [draftText, showDraftBox]);

  const openItems = useMemo(
    () => items.filter((it) => !resolvedIds[it.id]),
    [items, resolvedIds]
  );

  const openQuestions = useMemo(
    () => openItems.map((it) => it.question),
    [openItems]
  );

  function toggleResolved(id: string) {
    setResolvedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function handleDraftMessage() {
    if (draftLoading) return;
    setDraftLoading(true);
    setDraftNotice(null);
    setShowDraftBox(true);

    const fallbackDraft = buildFallbackSupplierMessage({
      supplierName,
      counterparty,
      quantity,
      unitLabel,
      questions: openQuestions,
      targetLine,
    });

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      const resolved = resolveDraftAfterAiAttempt({
        existingDraft: draftText,
        aiDraftMessage: null,
        fallbackDraft,
      });
      setDraftText(resolved.text);
      setDraftNotice(
        resolved.preservedExisting
          ? 'Đang ngoại tuyến; giữ nguyên nội dung bạn đang soạn để bạn sao chép.'
          : 'Đang ngoại tuyến; đã dựng sẵn tin nhắn tiếng Việt từ danh sách điểm cần hỏi.'
      );
      setDraftLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'draft_message',
          counterparty,
          counterpartyName: supplierName.trim() || 'Xưởng',
          targetLanguage: targetLang,
          quantity: typeof quantity === 'number' && Number.isFinite(quantity) ? quantity : 0,
          unitLabel: unitLabel || 'cái',
          questions: openQuestions,
        }),
      });
      const json = await res.json().catch(() => ({}));
      const rawAiMsg =
        res.ok && typeof json.draftMessage === 'string' ? json.draftMessage.trim() : '';
      const aiWithTarget =
        rawAiMsg && targetLine?.trim() ? `${rawAiMsg}\n${targetLine.trim()}` : rawAiMsg;

      const resolved = resolveDraftAfterAiAttempt({
        existingDraft: draftText,
        aiDraftMessage: aiWithTarget || null,
        fallbackDraft,
      });
      setDraftText(resolved.text);

      if (resolved.usedFallback) {
        const reasonPrefix =
          res.status === 429
            ? 'Đã chạm hạn mức AI hôm nay'
            : typeof json.error === 'string' && json.error.trim()
              ? json.error.trim()
              : 'AI tạm không khả dụng';
        setDraftNotice(
          resolved.preservedExisting
            ? `${reasonPrefix}; giữ nguyên nội dung bạn đang soạn để không mất chữ.`
            : `${reasonPrefix}; đã tự dựng tin nhắn tiếng Việt từ danh sách để bạn sao chép.`
        );
      }
    } catch {
      const resolved = resolveDraftAfterAiAttempt({
        existingDraft: draftText,
        aiDraftMessage: null,
        fallbackDraft,
      });
      setDraftText(resolved.text);
      setDraftNotice(
        resolved.preservedExisting
          ? 'Không kết nối được AI; giữ nguyên nội dung bạn đang soạn.'
          : 'Không kết nối được AI; đã tự dựng tin nhắn tiếng Việt từ danh sách để bạn sao chép.'
      );
    }

    setDraftLoading(false);
  }

  async function handleCopy() {
    const textToCopy =
      draftText.trim().length > 0
        ? draftText
        : buildFallbackSupplierMessage({
            supplierName,
            counterparty,
            quantity,
            unitLabel,
            questions: openQuestions,
            targetLine,
          });
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      const el = textareaRef.current;
      if (el) {
        el.select();
        document.execCommand('copy');
      }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const displayedDraft =
    draftText.trim().length > 0
      ? draftText
      : alwaysShowDraft
        ? buildFallbackSupplierMessage({
            supplierName,
            counterparty,
            quantity,
            unitLabel,
            questions: openQuestions,
            targetLine,
          })
        : '';

  if (items.length === 0 && !alwaysShowDraft) {
    return null;
  }

  return (
    <div className="qw-dash-card space-y-3 p-4">
      {/* Header: title + language switcher + primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E7EEF9] pb-2.5">
        <div className="flex items-center gap-2">
          <ShieldAlert size={16} className="shrink-0 text-[#A4202E]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[#0B1321]">
            Điểm cần hỏi lại xưởng ({openItems.length}/{items.length})
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {headerExtra}
          <div
            role="group"
            aria-label="Ngôn ngữ tin nhắn gửi xưởng"
            className="inline-flex rounded-[9px] border border-[#DCE6F5] bg-[#F5F8FE] p-0.5"
          >
            {LANG_OPTIONS.map((opt) => {
              const active = targetLang === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  title={opt.title}
                  aria-pressed={active}
                  onClick={() => setTargetLang(opt.value)}
                  className={`min-h-[28px] rounded-[7px] px-2 text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-white text-[#0B47CF] shadow-sm'
                      : 'text-[#64748B] hover:text-[#0B1321]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={draftLoading || (items.length > 0 && openItems.length === 0)}
            onClick={handleDraftMessage}
            className="btn-primary min-h-[34px] px-3 py-1.5 text-xs"
          >
            {draftLoading ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={14} aria-hidden="true" />
            )}
            <span>Soạn 1 tin nhắn gửi xưởng</span>
          </button>
        </div>
      </div>

      {/* Compact 1-line checklist */}
      {items.length > 0 ? (
        <ul className="divide-y divide-[#EDF2FA] rounded-[12px] border border-[#E7EEF9] bg-white">
          {items.map((item) => {
            const isResolved = Boolean(resolvedIds[item.id]);
            const isExpanded = Boolean(expandedIds[item.id]);
            const hasDetails = Boolean(item.sourceQuote || (item.reason && item.reason !== item.question));
            return (
              <li key={item.id} className="px-3 py-2 text-xs">
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={isResolved}
                    onChange={() => toggleResolved(item.id)}
                    aria-label={`Đánh dấu đã rõ: ${item.label}`}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#0B47CF]"
                  />
                  <button
                    type="button"
                    aria-expanded={hasDetails ? isExpanded : undefined}
                    onClick={() => hasDetails && toggleExpanded(item.id)}
                    className={`flex min-w-0 flex-1 items-start justify-between gap-2 text-left ${
                      hasDetails ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div
                      className={`min-w-0 flex-1 leading-snug ${
                        isResolved ? 'text-[#94A3B8] line-through' : 'text-[#0B1321]'
                      }`}
                    >
                      <span
                        className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          item.severity === 'high'
                            ? 'bg-[#FDECEE] text-[#A4202E]'
                            : 'bg-[#FFF4DB] text-[#8A5A00]'
                        }`}
                      >
                        {item.label}
                      </span>
                      <span className="font-medium">{item.question}</span>
                    </div>
                    {hasDetails && (
                      <span className="mt-0.5 shrink-0 text-[#64748B]" aria-hidden="true">
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </span>
                    )}
                  </button>
                </div>

                {hasDetails && isExpanded && (
                  <div className="mt-2 ml-6 space-y-1 rounded-[10px] border border-[#E7EEF9] bg-[#F8FAFE] px-3 py-2 text-[11px] text-[#475569]">
                    {item.sourceQuote && (
                      <div className="italic text-[#334155]">
                        Trích dẫn nguồn: “{item.sourceQuote}”
                      </div>
                    )}
                    {item.reason && item.reason !== item.question && (
                      <div>Ghi chú: {item.reason}</div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-[10px] bg-[#F8FAFE] px-3 py-2 text-xs text-[#475569]">
          Báo giá này chưa có điểm mờ cần hỏi thêm. Bạn vẫn có thể soạn nhanh tin nhắn xác nhận đơn bên dưới.
        </p>
      )}

      {/* Auto-expanding draft textarea + Copy button (never auto-sends) */}
      {showDraftBox && (
        <div className="overflow-hidden rounded-[14px] border border-[#DCE6F5] bg-[#F5F8FE]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] bg-white px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B1321]">
              <MessageSquareText size={14} className="text-[#0B47CF]" aria-hidden="true" />
              <span>Bản nháp tin nhắn (chỉ sao chép, không tự gửi)</span>
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="btn-primary min-h-[32px] px-3 py-1 text-xs"
            >
              {copied ? (
                <>
                  <Check size={13} aria-hidden="true" /> Đã sao chép
                </>
              ) : (
                <>
                  <Copy size={13} aria-hidden="true" /> Sao chép
                </>
              )}
            </button>
          </div>

          {draftNotice && (
            <div className="border-b border-[#F5D693] bg-[#FFF8E8] px-3 py-1.5 text-[11px] font-medium text-[#8A5A00]">
              {draftNotice}
            </div>
          )}

          <textarea
            ref={textareaRef}
            aria-label="Bản nháp tin nhắn gửi xưởng"
            className="w-full resize-none overflow-hidden bg-[#F5F8FE] p-3 text-xs leading-relaxed text-[#0B1321] focus:outline-none sm:text-sm"
            rows={4}
            value={displayedDraft}
            onChange={(e) => setDraftText(e.target.value)}
          />

          {footerExtra}
        </div>
      )}
    </div>
  );
}
