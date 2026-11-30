'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  buildEngineExplanationText,
  formatVND,
} from '@/lib/economics-engine';
import type {
  BatchNextActionButton,
  BatchNextActionItem,
  BatchVerdictResult,
} from '@/lib/batch-verdict';
import { formatExplanationDisplay } from '@/lib/number-format';
import type { Batch } from '@/types/database';

interface BatchVerdictCardProps {
  batch: Batch;
  verdict: BatchVerdictResult;
  nextActions: BatchNextActionItem[];
  saving?: boolean;
  onAddQuote: () => void;
  onReviewQuote: (quoteId: string, focusField?: string) => void;
  onOpenNegotiate: () => void;
  onOpenDossier: () => void;
  onFinalizeQuote: (quoteId: string) => void;
  onOpenPostTimelines: () => void;
  onOpenSettlement: () => void;
}

interface AiExplainState {
  text: string;
  source: 'ai' | 'engine_fallback';
  loading: boolean;
  error?: string;
}

export default function BatchVerdictCard({
  batch,
  verdict,
  nextActions,
  saving = false,
  onAddQuote,
  onReviewQuote,
  onOpenNegotiate,
  onOpenDossier,
  onFinalizeQuote,
  onOpenPostTimelines,
  onOpenSettlement,
}: BatchVerdictCardProps) {
  const [aiExplain, setAiExplain] = useState<AiExplainState | null>(null);

  function triggerAction(action: Pick<BatchNextActionButton, 'actionType' | 'quoteId' | 'focusField'>) {
    switch (action.actionType) {
      case 'add_quote':
        onAddQuote();
        break;
      case 'review_quote':
        if (action.quoteId) onReviewQuote(action.quoteId, action.focusField);
        break;
      case 'open_prep_negotiate':
        onOpenNegotiate();
        break;
      case 'open_prep_dossier':
        onOpenDossier();
        break;
      case 'finalize_quote':
        if (action.quoteId) onFinalizeQuote(action.quoteId);
        break;
      case 'open_post_timelines':
        onOpenPostTimelines();
        break;
      case 'open_settlement':
        onOpenSettlement();
        break;
    }
  }

  async function handleRequestAiExplain() {
    const evalItem = verdict.primaryEvaluation;
    if (!evalItem) return;

    setAiExplain({
      text: aiExplain?.text ?? buildEngineExplanationText(evalItem, batch.max_deposit_budget),
      source: 'engine_fallback',
      loading: true,
    });

    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'explain',
          evaluation: evalItem,
          maxCashToday: batch.max_deposit_budget,
        }),
      });
      const json = await res.json();
      if (json.explanation?.text) {
        setAiExplain({
          text: json.explanation.text,
          source: json.explanation.source === 'ai' ? 'ai' : 'engine_fallback',
          loading: false,
        });
      } else {
        setAiExplain({
          text: buildEngineExplanationText(evalItem, batch.max_deposit_budget),
          source: 'engine_fallback',
          loading: false,
          error: json.error ?? 'AI tạm không khả dụng; đang hiển thị giải thích dựng từ số liệu.',
        });
      }
    } catch {
      setAiExplain({
        text: buildEngineExplanationText(evalItem, batch.max_deposit_budget),
        source: 'engine_fallback',
        loading: false,
        error: 'Không kết nối được AI; đang hiển thị giải thích dựng từ số liệu.',
      });
    }
  }

  // Đợt chưa có báo giá: chỉ hiện khối "Việc tiếp theo" = "Thêm báo giá đầu tiên"
  if (verdict.status === 'empty') {
    const firstAction = nextActions[0];
    return (
      <section
        data-tour="bd-verdict"
        aria-label="Việc tiếp theo"
        className="qw-dash-card flex flex-wrap items-center justify-between gap-4 border-[#BFD4F5] bg-[#F5F8FE] p-4 sm:p-5"
      >
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0B47CF]">
            Việc tiếp theo
          </div>
          <p className="text-sm font-semibold text-[#0B1321]">
            {firstAction?.label ?? 'Thêm báo giá đầu tiên để bắt đầu đối chiếu.'}
          </p>
        </div>
        <button type="button" onClick={onAddQuote} className="btn-primary shrink-0">
          <Plus size={16} aria-hidden="true" />
          <span>{firstAction?.ctaLabel ?? 'Thêm báo giá đầu tiên'}</span>
        </button>
      </section>
    );
  }

  const metrics = verdict.metrics;
  const isProvisionalVerdict = verdict.status === 'pending_only';
  const metricCardBase = isProvisionalVerdict
    ? 'rounded-[12px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3'
    : 'rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] p-3';
  const accentBorder =
    verdict.status === 'recommended'
      ? 'border-[#93B8F4] bg-white'
      : verdict.status === 'finalized'
        ? 'border-[#86EFAC] bg-white'
        : verdict.status === 'none_qualified'
          ? 'border-[#F5C2C7] bg-white'
          : 'border-[#F5D693] bg-white';

  const statusBadge =
    verdict.status === 'recommended' ? (
      <span className="badge-brand">
        <Award size={13} aria-hidden="true" /> Kết luận đề xuất
      </span>
    ) : verdict.status === 'finalized' ? (
      <span className="badge-ok">
        <CheckCircle2 size={13} aria-hidden="true" /> Đã chốt xưởng
      </span>
    ) : verdict.status === 'none_qualified' ? (
      <span className="badge-danger">
        <AlertTriangle size={13} aria-hidden="true" /> Vượt giới hạn đợt
      </span>
    ) : (
      <span className="badge-warn">
        <Clock size={13} aria-hidden="true" /> Chờ bổ sung dữ liệu
      </span>
    );

  return (
    <section
      data-tour="bd-verdict"
      aria-label="Kết luận và việc tiếp theo"
      className={`qw-dash-card relative space-y-4 border-2 p-5 sm:p-6 ${accentBorder}`}
    >
      {/* Dòng 1: Kết luận chính + nút phụ Giải thích bằng AI */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">{statusBadge}</div>
          <h2 className="text-xl font-extrabold leading-tight tracking-[-0.02em] text-[#0B1321] sm:text-2xl">
            {verdict.headline}
          </h2>
          {verdict.reason && (
            <p className="max-w-3xl text-xs leading-relaxed text-[#334155] sm:text-sm">
              {verdict.reason}
            </p>
          )}
        </div>

        {verdict.primaryEvaluation && (
          <button
            type="button"
            disabled={aiExplain?.loading}
            onClick={handleRequestAiExplain}
            className="btn-ghost min-h-[38px] shrink-0 px-3 py-1.5 text-xs font-semibold text-[#0B47CF]"
          >
            {aiExplain?.loading ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={14} aria-hidden="true" />
            )}
            <span>Giải thích bằng AI</span>
          </button>
        )}
      </div>

      {/* 4 con số cốt lõi đọc trực tiếp từ economics-engine */}
      {metrics && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className={metricCardBase}>
            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-[#475569]">
              <span>Giá vốn / {batch.unit_label}</span>
              {isProvisionalVerdict && (
                <span className="rounded-full border border-[#F5D487] bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-semibold text-[#8A5A00]">
                  Tạm tính, chưa xác nhận
                </span>
              )}
            </div>
            <div
              className={`num mt-1 text-base font-extrabold sm:text-lg ${
                isProvisionalVerdict
                  ? 'text-[#64748B]'
                  : metrics.costOverCeilingPerUnit !== null
                    ? 'text-[#A4202E]'
                    : 'text-[#0B1321]'
              }`}
            >
              {metrics.landedCostPerUnit !== null
                ? formatVND(metrics.landedCostPerUnit)
                : 'Chưa đủ dữ liệu'}
            </div>
            {!isProvisionalVerdict && (
              <div className="mt-0.5 text-[11px] text-[#64748B]">
                {metrics.costOverCeilingPerUnit !== null
                  ? `Vượt trần ${formatVND(metrics.costOverCeilingPerUnit)}`
                  : metrics.maxAllowableLandedCost !== null
                    ? `Trần tối đa ${formatVND(metrics.maxAllowableLandedCost)}`
                    : metrics.usesUpperBound
                      ? 'Cận trên gồm dự phòng'
                      : 'Đơn giá vốn đã biết'}
              </div>
            )}
          </div>

          <div className={metricCardBase}>
            <div className="text-[11px] font-semibold text-[#475569]">
              Lãi gộp ước tính / {batch.unit_label}
            </div>
            <div
              className={`num mt-1 text-base font-extrabold sm:text-lg ${
                isProvisionalVerdict || metrics.unitGrossProfit === null
                  ? 'text-[#64748B]'
                  : metrics.unitGrossProfit > 0
                    ? 'text-[#15803D]'
                    : 'text-[#A4202E]'
              }`}
            >
              {metrics.unitGrossProfit !== null
                ? formatVND(metrics.unitGrossProfit)
                : 'Chưa có giá bán'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#64748B]">
              {isProvisionalVerdict
                ? 'Tạm tính, chưa xác nhận'
                : metrics.estimatedGrossMarginPercent !== null
                  ? `Biên ước tính ${metrics.estimatedGrossMarginPercent.toFixed(1)}%`
                  : 'Nhập giá bán & phí sàn để tính'}
            </div>
            {metrics.unitGrossProfit !== null && metrics.confirmedLandedCostPerUnit !== null && (
              <div className="mt-0.5 text-[11px] text-[#64748B]">
                {`Tính trên giá vốn đã biết ${formatVND(metrics.confirmedLandedCostPerUnit)}, chưa gồm dự phòng`}
              </div>
            )}
          </div>

          <div
            className={`rounded-[12px] border p-3 ${
              isProvisionalVerdict
                ? 'border-dashed border-[#CBD5E1] bg-[#F8FAFC]'
                : metrics.depositBudgetExceeded
                  ? 'border-[#F5C2C7] bg-[#FDECEE]/60'
                  : 'border-[#E7EEF9] bg-[#F8FAFE]'
            }`}
          >
            <div className="text-[11px] font-semibold text-[#475569]">Phải chuyển hôm nay</div>
            <div
              className={`num mt-1 text-base font-extrabold sm:text-lg ${
                isProvisionalVerdict
                  ? 'text-[#64748B]'
                  : metrics.depositBudgetExceeded
                    ? 'text-[#A4202E]'
                    : 'text-[#0B47CF]'
              }`}
            >
              {metrics.cashRequiredToday !== null
                ? formatVND(metrics.cashRequiredToday)
                : 'Chưa rõ mức cọc'}
            </div>
            <div
              className={`mt-0.5 text-[11px] font-medium ${
                isProvisionalVerdict
                  ? 'text-[#64748B]'
                  : metrics.depositBudgetExceeded
                    ? 'text-[#A4202E]'
                    : 'text-[#64748B]'
              }`}
            >
              {isProvisionalVerdict
                ? 'Tạm tính, chưa xác nhận'
                : metrics.depositBudgetExceeded && metrics.depositOverBudgetAmount !== null
                  ? `Vượt hạn mức ${formatVND(metrics.depositOverBudgetAmount)}`
                  : metrics.maxDepositBudget !== null && metrics.maxDepositBudget > 0
                    ? `Hạn mức ${formatVND(metrics.maxDepositBudget)}`
                    : 'Chưa đặt hạn mức'}
            </div>
          </div>

          <div className={metricCardBase}>
            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-[#475569]">
              <span>Vốn cần chuẩn bị (tối đa)</span>
              {isProvisionalVerdict && (
                <span className="rounded-full border border-[#F5D487] bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-semibold text-[#8A5A00]">
                  Tạm tính, chưa xác nhận
                </span>
              )}
            </div>
            <div
              className={`num mt-1 text-base font-extrabold sm:text-lg ${
                isProvisionalVerdict ? 'text-[#64748B]' : 'text-[#0B1321]'
              }`}
            >
              {metrics.maxTotalCapital !== null
                ? formatVND(metrics.maxTotalCapital)
                : 'Chưa đủ dữ liệu'}
            </div>
            {!isProvisionalVerdict && (
              <div className="mt-0.5 text-[11px] text-[#64748B]">
                {metrics.usesUpperBound
                  ? 'Tổng chi phí cận trên gồm dự phòng'
                  : 'Tổng chi phí đã biết cả đợt'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Ghi chú còn báo giá Chờ xác nhận */}
      {verdict.pendingNotice && (
        <div className="flex items-start gap-2 rounded-[12px] border border-[#F5D693] bg-[#FFF8E8] px-3.5 py-2.5 text-xs font-semibold text-[#8A5A00]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{verdict.pendingNotice}</span>
        </div>
      )}

      {/* Giải thích bằng AI (tùy chọn khi bấm nút) */}
      {aiExplain && (
        <div className="space-y-1 rounded-[12px] border border-[#BFD4F5] bg-[#F5F8FE] p-3.5 text-xs text-[#0B1321]">
          <div className="flex items-center justify-between gap-2 font-bold text-[#0B47CF]">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles size={13} aria-hidden="true" />
              {aiExplain.source === 'ai'
                ? 'Giải thích bằng AI (đã đối chiếu bộ tính)'
                : 'Giải thích dựng từ bộ tính'}
            </span>
            <button
              type="button"
              onClick={() => setAiExplain(null)}
              className="text-[11px] font-semibold text-[#64748B] hover:text-[#0B1321]"
            >
              Đóng
            </button>
          </div>
          <p className="leading-relaxed text-[#334155]">
            {formatExplanationDisplay(aiExplain.text)}
          </p>
          {aiExplain.error && <p className="text-[11px] text-[#8A5A00]">{aiExplain.error}</p>}
        </div>
      )}

      {/* Khối Việc tiếp theo (tối đa 3 mục) */}
      {nextActions.length > 0 && (
        <div className="space-y-2 border-t border-[#E7EEF9] pt-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#475569]">
            Việc tiếp theo
          </div>
          <ul className="space-y-2">
            {nextActions.slice(0, 3).map((action) => {
              const buttons: BatchNextActionButton[] = [
                {
                  ctaLabel: action.ctaLabel,
                  actionType: action.actionType,
                  quoteId: action.quoteId,
                  focusField: action.focusField,
                },
                ...(action.secondaryActions ?? []),
              ];
              return (
                <li
                  key={action.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] px-3.5 py-2.5"
                >
                  <span className="min-w-0 flex-1 text-xs font-medium text-[#0B1321] sm:text-sm">
                    {action.label}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {buttons.map((btn, idx) => {
                      const isPrimaryAction = btn.actionType === 'finalize_quote';
                      return (
                        <button
                          key={`${action.id}-btn-${idx}`}
                          type="button"
                          disabled={saving && isPrimaryAction}
                          onClick={() => triggerAction(btn)}
                          className={
                            isPrimaryAction
                              ? 'btn-primary min-h-[34px] shrink-0 px-3 py-1.5 text-xs'
                              : 'btn-ghost min-h-[34px] shrink-0 bg-white px-3 py-1.5 text-xs text-[#0B47CF]'
                          }
                        >
                          <span>{btn.ctaLabel}</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
