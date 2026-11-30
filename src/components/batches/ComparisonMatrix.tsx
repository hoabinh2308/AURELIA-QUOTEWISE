'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Inbox,
  Link2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildEngineExplanationText,
  evaluateFinalizeReadiness,
  formatVND,
  sortEvaluatedQuotes,
  type QuoteEvaluationResult,
  type QuoteSortCriteria,
} from '@/lib/economics-engine';
import { checkBatchQuotesComparability } from '@/lib/ai/comparability-guard';
import type { ComparabilityWarningOutputItem } from '@/lib/ai/prompts';
import { PROCUREMENT_CONCEPT_FORMULAS } from '@/lib/ui-mode-hints';
import { SHOW_RANKING } from '@/lib/feature-flags';
import { formatMissingItemLabel } from '@/lib/batch-verdict';
import { formatExplanationDisplay } from '@/lib/number-format';
import EmptyStateCard from '@/components/ui/EmptyStateCard';
import TermHelpTip from '@/components/ui/TermHelpTip';
import type { Batch, BatchDocument, Quote } from '@/types/database';

const COMPARABILITY_DIMENSION_LABELS: Record<string, string> = {
  spec: 'Quy cách sản phẩm',
  quality: 'Chất lượng / vật liệu',
  defect_handling: 'Xử lý hàng lỗi',
  service_scope: 'Phạm vi dịch vụ',
  price_basis: 'Điều kiện giá',
};

const RISK_CATEGORY_LABELS: Record<string, string> = {
  hidden_cost: 'Chi phí ẩn',
  deposit_ambiguity: 'Mơ hồ cơ sở cọc',
  deposit_risk: 'Rủi ro tiền cọc',
  deposit_terms: 'Điều khoản đặt cọc',
  unclear_terms: 'Điều khoản chưa rõ',
  missing_info: 'Thông tin còn thiếu',
  shipping_risk: 'Rủi ro vận chuyển',
  delivery_risk: 'Rủi ro giao hàng',
  quality_risk: 'Rủi ro chất lượng',
  return_policy: 'Điều khoản đổi trả',
  validity_risk: 'Hiệu lực báo giá',
  supplier_identity: 'Xác minh danh tính bên bán',
  ddp_scope: 'Phạm vi trọn gói / DDP chưa rõ',
  document_gap: 'Thiếu chứng từ / phụ lục đối chiếu',
  compensation_terms: 'Điều khoản bồi thường / bảo hiểm',
  tier_boundary: 'Điểm biên / quy tắc bậc cước',
};

function DetailRow({
  k,
  v,
  tone,
}: {
  k: string;
  v: React.ReactNode;
  tone?: 'ok' | 'warn' | 'bad';
}) {
  const c =
    tone === 'ok'
      ? 'text-[#15803D]'
      : tone === 'warn'
      ? 'text-[#8A5A00]'
      : tone === 'bad'
      ? 'text-[#A4202E]'
      : 'text-[#0B1321]';
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
      <span className="text-[#475569]">{k}</span>
      <span className={`num text-right ${c}`}>{v}</span>
    </div>
  );
}

export default function ComparisonMatrix({
  results,
  quotes,
  batch,
  documents = [],
  onReview,
  onSelect,
  onAddQuote,
  onAttach,
  onUnassign,
  onDelete,
}: {
  results: QuoteEvaluationResult[];
  quotes: Quote[];
  batch: Batch;
  documents?: BatchDocument[];
  onReview: (q: Quote) => void;
  onSelect: (id: string) => void;
  onAddQuote: () => void;
  onAttach: () => void;
  onUnassign?: (q: Quote) => void;
  onDelete?: (q: Quote) => void;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [selectedVariantByQuote, setSelectedVariantByQuote] = useState<Record<string, string>>({});
  const [sortBy, setSortBy] = useState<QuoteSortCriteria>('unit_cost_asc');
  const [showReferenceScore, setShowReferenceScore] = useState(false);
  const [aiExplanations, setAiExplanations] = useState<
    Record<string, { text: string; source: 'ai_verified' | 'engine_fallback'; loading?: boolean; error?: string }>
  >({});
  const [aiComparabilityWarnings, setAiComparabilityWarnings] = useState<
    ComparabilityWarningOutputItem[]
  >([]);
  const [checkingComparability, setCheckingComparability] = useState(false);
  const [comparabilityErr, setComparabilityErr] = useState<string | null>(null);

  async function runComparabilityCheck() {
    if (quotes.length < 2) return;
    setCheckingComparability(true);
    setComparabilityErr(null);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'check_comparability',
          quotes: quotes.map((q) => ({
            id: q.id,
            supplier_name: q.supplier_name,
            quoted_item_name: q.quoted_item_name,
            quoted_unit: q.quoted_unit,
            conversion_factor: q.conversion_factor,
            price_basis: q.price_basis ?? 'unknown',
            raw_source_text: q.raw_source_text,
            translated_text: q.translated_text,
            user_notes: q.user_notes,
          })),
        }),
      });
      const json = (await res.json()) as {
        aiWarnings?: ComparabilityWarningOutputItem[];
        error?: string;
      };
      if (!res.ok) {
        setComparabilityErr(
          json.error ?? 'AI chưa kiểm tra được, bạn xem bảng đối chiếu bên dưới.'
        );
      } else {
        setAiComparabilityWarnings(json.aiWarnings ?? []);
      }
    } catch {
      setComparabilityErr('Không kết nối được AI để kiểm tra khác biệt quy cách.');
    }
    setCheckingComparability(false);
  }

  async function requestAiExplanation(r: QuoteEvaluationResult) {
    setAiExplanations((prev) => ({
      ...prev,
      [r.quoteId]: {
        text: prev[r.quoteId]?.text ?? buildEngineExplanationText(r, batch.max_deposit_budget),
        source: 'engine_fallback',
        loading: true,
      },
    }));
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'explain',
          evaluation: r,
          maxCashToday: batch.max_deposit_budget,
        }),
      });
      const json = await res.json();
      if (json.explanation?.text) {
        setAiExplanations((prev) => ({
          ...prev,
          [r.quoteId]: {
            text: json.explanation.text,
            source: json.explanation.source,
            loading: false,
          },
        }));
      } else {
        setAiExplanations((prev) => ({
          ...prev,
          [r.quoteId]: {
            text: buildEngineExplanationText(r, batch.max_deposit_budget),
            source: 'engine_fallback',
            loading: false,
            error: json.error ?? 'AI tạm không khả dụng; đang dùng lời giải thích dựng từ bộ tính.',
          },
        }));
      }
    } catch {
      setAiExplanations((prev) => ({
        ...prev,
        [r.quoteId]: {
          text: buildEngineExplanationText(r, batch.max_deposit_budget),
          source: 'engine_fallback',
          loading: false,
          error: 'Không kết nối được AI; đang dùng lời giải thích dựng từ bộ tính.',
        },
      }));
    }
  }

  const effectiveSortBy: QuoteSortCriteria =
    !SHOW_RANKING && sortBy === 'reference_score_desc' ? 'unit_cost_asc' : sortBy;
  const sortedResults = sortEvaluatedQuotes(results, effectiveSortBy);
  const confirmedResults = sortedResults.filter((r) => r.confirmationState === 'confirmed');
  const pendingResults = sortedResults.filter((r) => r.confirmationState === 'pending_confirmation');
  const topConfirmedQuoteId = confirmedResults.length > 0 ? confirmedResults[0].quoteId : null;
  const codeComparability = checkBatchQuotesComparability(quotes);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center text-lg font-bold text-[#0B1321]">
          <span>Bảng so sánh phương án ({results.length})</span>
          <TermHelpTip
            term="Bảng so sánh phương án"
            meaning="Mặc định sắp theo giá vốn thấp nhất. Phương án thiếu thông tin hoặc chưa xác nhận sẽ tách riêng ở nhóm Chờ xác nhận."
          />
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Cách sắp xếp phương án"
            className="input h-9 w-auto py-1 text-xs font-semibold"
            value={effectiveSortBy}
            onChange={(e) => setSortBy(e.target.value as QuoteSortCriteria)}
          >
            <option value="unit_cost_asc">Sắp theo giá vốn thấp nhất</option>
            <option value="cash_today_asc">Sắp theo tiền chuyển hôm nay thấp nhất</option>
            {SHOW_RANKING && showReferenceScore && (
              <option value="reference_score_desc">Sắp theo xếp hạng tham khảo</option>
            )}
          </select>
          {SHOW_RANKING && (
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() => {
                setShowReferenceScore((v) => {
                  const next = !v;
                  if (!next && sortBy === 'reference_score_desc') {
                    setSortBy('unit_cost_asc');
                  }
                  return next;
                });
              }}
            >
              {showReferenceScore ? 'Ẩn Xếp hạng tham khảo' : 'Xếp hạng tham khảo'}
            </button>
          )}
          <button type="button" className="btn-ghost text-xs sm:text-sm" onClick={onAttach}>
            <Link2 size={16} /> Gắn từ hộp chờ
          </button>
          <button type="button" className="btn-primary text-xs sm:text-sm" onClick={onAddQuote}>
            <Plus size={16} /> Thêm báo giá mới
          </button>
        </div>
      </div>

      {quotes.length >= 2 && (
        <div className="card space-y-2.5 border-[#B45309]/30 bg-[#FFFBF5] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#9A3412]">
              Kiểm tra khác biệt giữa các báo giá
            </span>
            <button
              type="button"
              disabled={checkingComparability}
              onClick={runComparabilityCheck}
              className="btn-ghost min-h-[34px] bg-white px-3 py-1 text-xs text-[#0B47CF]"
            >
              <Sparkles size={13} />{' '}
              {checkingComparability ? 'Đang kiểm tra...' : 'Quét khác biệt bằng AI'}
            </button>
          </div>

          {comparabilityErr && (
            <div className="rounded-[10px] bg-[#FDECEE] px-3 py-2 font-medium text-[#A4202E]">
              {comparabilityErr}
            </div>
          )}

          {codeComparability.warnings.length > 0 && (
            <div className="space-y-1.5">
              {codeComparability.warnings.map((w, idx) => (
                <div
                  key={`code-comp-${idx}`}
                  className="rounded-[10px] border border-[#D97706]/35 bg-white px-3 py-2 text-[#0B1321]"
                >
                  <div className="font-bold text-[#9A3412]">{w.message}</div>
                  <div className="mt-0.5 text-[11px] text-[#475569]">
                    Trích nguồn: “{w.source_quote}” · Gợi ý hỏi: {w.suggestedQuestion}
                  </div>
                </div>
              ))}
            </div>
          )}

          {aiComparabilityWarnings.length > 0 && (
            <div className="space-y-1.5">
              {aiComparabilityWarnings.map((aw, idx) => (
                <div
                  key={`ai-comp-${idx}`}
                  className="rounded-[10px] border border-[#6BA3F5]/40 bg-white px-3 py-2 text-[#0B1321]"
                >
                  <div className="font-bold text-[#0B47CF]">
                    [{COMPARABILITY_DIMENSION_LABELS[aw.dimension] ?? aw.dimension}] {aw.supplier_name}:{' '}
                    {aw.warning}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#475569]">
                    Nguyên văn: “{aw.source_quote}” · Nên hỏi: {aw.suggested_question}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {results.length === 0 ? (
        <EmptyStateCard title="Đợt nhập chưa có báo giá nào để đối chiếu" />
      ) : (
        <div className="space-y-6">
          {[
            {
              groupKey: 'confirmed',
              title: null as string | null,
              items: confirmedResults,
            },
            {
              groupKey: 'pending',
              title:
                pendingResults.length > 0
                  ? `Chờ xác nhận (${pendingResults.length}) · Cần đủ thông tin trước khi chốt`
                  : null,
              items: pendingResults,
            },
          ]
            .filter((g) => g.items.length > 0)
            .map((group) => (
              <div
                key={group.groupKey}
                id={group.groupKey === 'pending' ? 'cho-xac-nhan' : undefined}
                data-section={group.groupKey === 'pending' ? 'unconfirmed' : undefined}
                className="space-y-3 scroll-mt-24"
              >
                {group.title && (
                  <div className="rounded-[12px] border border-[#F5D693] bg-[#FFF8E8] px-3.5 py-2 text-xs font-bold text-[#8A5A00]">
                    {group.title}
                  </div>
                )}
                <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
                  {group.items.map((r, i) => {
                    const q = quotes.find((x) => x.id === r.quoteId);
                    if (!q) return null;
                    const chosen = batch.selected_quote_id === q.id;
                    const isTopRanked =
                      r.confirmationState === 'confirmed' && r.quoteId === topConfirmedQuoteId;

                    const activeVariantId = selectedVariantByQuote[r.quoteId];
                    const activeVariant =
                      r.depositVariants.length > 0
                        ? r.depositVariants.find((v) => v.id === activeVariantId) ?? r.depositVariants[0]
                        : null;

                    const displayCashToday = activeVariant ? activeVariant.cashRequiredToday : r.cashRequiredToday;
                    const displayDepositAmount = activeVariant ? activeVariant.depositAmount : r.depositAmount;
                    const displayBuyingAgentFee = activeVariant ? activeVariant.buyingAgentFee : r.buyingAgentFee;
                    const displayTotalKnown = activeVariant ? activeVariant.totalKnownCost : r.totalKnownCost;
                    const displayLandedPerUnit = activeVariant ? activeVariant.knownCostPerUnit : r.landedCostPerUnit;
                    const displayRemainingLater = activeVariant
                      ? activeVariant.remainingPayableLater
                      : r.remainingPayableLater;
                    const displayCapDelta = activeVariant ? activeVariant.capDelta : r.capDelta;
                    const displayDepositProvisional = activeVariant
                      ? activeVariant.isProvisional
                      : r.isDepositProvisional;
                    const displayBudgetRatio =
                      batch.max_deposit_budget !== null &&
                      batch.max_deposit_budget > 0 &&
                      displayCashToday !== null
                        ? (displayCashToday / batch.max_deposit_budget) * 100
                        : r.depositBudgetRatioPercent;
                    const displayBudgetExceeded =
                      batch.max_deposit_budget !== null &&
                      batch.max_deposit_budget > 0 &&
                      displayCashToday !== null
                        ? displayCashToday > batch.max_deposit_budget
                        : r.depositBudgetExceeded;

                    const contingencyPct =
                      batch.contingency_percent !== null &&
                      batch.contingency_percent !== undefined &&
                      Number.isFinite(batch.contingency_percent) &&
                      batch.contingency_percent > 0
                        ? Math.min(100, batch.contingency_percent)
                        : 0;
                    const displayEstimatedExtra = r.landedCostRange?.estimatedExtraTotal ?? 0;
                    const displayRange =
                      displayTotalKnown !== null && displayLandedPerUnit !== null && r.effectiveQuantity > 0
                        ? (() => {
                            const basePlusEst = displayTotalKnown + displayEstimatedExtra;
                            const contingencyAmt = (basePlusEst * contingencyPct) / 100;
                            const upperTotal = basePlusEst + contingencyAmt;
                            return {
                              confirmedTotal: displayTotalKnown,
                              confirmedPerUnit: displayLandedPerUnit,
                              estimatedExtraTotal: displayEstimatedExtra,
                              contingencyAmount: contingencyAmt,
                              upperBoundTotal: upperTotal,
                              upperBoundPerUnit: upperTotal / r.effectiveQuantity,
                              hasRange: displayEstimatedExtra > 0 || contingencyAmt > 0,
                            };
                          })()
                        : r.landedCostRange;

                    const budgetPct = displayBudgetRatio ?? 0;
                    const clampedPct = Math.min(100, Math.max(0, budgetPct));
                    const isDetailsOpen = Boolean(expandedCardIds[r.quoteId]);
                    const riskTotal = q.commercial_risk_flags.length + r.disqualificationReasons.length;

                    return (
                      <div
                        key={r.quoteId}
                        className={`card flex flex-col justify-between space-y-4 bg-white p-5 ${
                          isTopRanked
                            ? 'border-2 border-[#0B47CF]'
                            : chosen
                            ? 'border-2 border-[#15803D]'
                            : 'border border-[#DCE6F5]'
                        }`}
                      >
                        <div className="space-y-4">
                          {/* Header: Rank, Supplier & Optional Reference Score */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="num inline-flex h-6 items-center rounded-[8px] bg-[#0B1321] px-2 text-xs text-white">
                                  #{i + 1}
                                </span>
                                {isTopRanked && (
                                  <span className="badge-brand">
                                    <Award size={13} /> Tối ưu nhất nhóm đã xác nhận
                                  </span>
                                )}
                                {chosen && (
                                  <span className="badge-ok">
                                    <CheckCircle2 size={13} /> Đã chốt xưởng
                                  </span>
                                )}
                              </div>
                              <h3 className="truncate text-lg font-extrabold text-[#0B1321]">{r.supplierName}</h3>
                              {r.confirmationState === 'pending_confirmation' ? (
                                <span className="badge-warn whitespace-normal text-left leading-snug">
                                  <AlertTriangle size={13} className="shrink-0" />
                                  <span>
                                    Chờ xác nhận
                                    {r.missingItems.length > 0
                                      ? ` (${r.missingItems.length} mục: ${r.missingItems.map(formatMissingItemLabel).join(', ')})`
                                      : ' (Chưa rà soát)'}
                                  </span>
                                </span>
                              ) : (
                                <span className="badge-ok">
                                  <CheckCircle2 size={13} /> Đủ dữ liệu xác nhận
                                </span>
                              )}
                            </div>

                            {SHOW_RANKING && showReferenceScore && (
                              <div className="shrink-0 rounded-[14px] border border-[#DCE6F5] bg-[#F5F8FE] px-3 py-2 text-center">
                                {r.weightedScore !== null ? (
                                  <>
                                    <div className="num text-xl leading-none text-[#0B1321]">
                                      {r.weightedScore}
                                    </div>
                                    <div className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-[#475569]">
                                      tham khảo
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-[11px] font-semibold text-[#64748B]">Chưa đủ số</div>
                                )}
                              </div>
                            )}
                          </div>

                  {/* Primary Highlights: Cash Required Today (centerpiece) & Known Cost/SP */}
                  <div className="grid grid-cols-2 gap-3 border-t border-[#DCE6F5] pt-4">
                    <div
                      className={`rounded-[12px] p-3 ${
                        displayBudgetExceeded
                          ? 'bg-[#FDECEE]'
                          : displayDepositProvisional
                          ? 'bg-[#FFF4DB]'
                          : 'bg-[#ECF3FE]'
                      }`}
                    >
                      <div className="flex items-center text-[11px] font-semibold text-[#475569]">
                        <span>Phải chuyển hôm nay</span>
                        <TermHelpTip
                          term={PROCUREMENT_CONCEPT_FORMULAS[1].term}
                          formula={PROCUREMENT_CONCEPT_FORMULAS[1].formula}
                          meaning={PROCUREMENT_CONCEPT_FORMULAS[1].meaning}
                        />
                      </div>
                      <div
                        className={`mt-1 whitespace-nowrap text-lg font-extrabold sm:text-xl ${
                          displayBudgetExceeded
                            ? 'text-[#A4202E]'
                            : displayDepositProvisional
                            ? 'text-[#8A5A00]'
                            : 'text-[#0B47CF]'
                        }`}
                      >
                        {displayCashToday !== null ? (
                          <span className="num">{formatVND(displayCashToday)}</span>
                        ) : (
                          <span className="text-xs font-semibold text-[#8A5A00]">Chưa rõ tỷ lệ cọc</span>
                        )}
                      </div>
                      {displayDepositAmount !== null && displayBuyingAgentFee > 0 && (
                        <div className="mt-1 text-[10px] text-[#475569]">
                          Cọc: <span className="num">{formatVND(displayDepositAmount)}</span> + Phí mua hộ:{' '}
                          <span className="num">{formatVND(displayBuyingAgentFee)}</span>
                        </div>
                      )}
                    </div>

                    <div className={`rounded-[12px] p-3 ${displayRange?.hasRange ? 'bg-[#FFF8E8] border border-[#F5D693]' : 'bg-[#F5F8FE]'}`}>
                      <div className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[#475569]">
                        <span>Chi phí đã biết / SP</span>
                        <TermHelpTip
                          term={PROCUREMENT_CONCEPT_FORMULAS[2].term}
                          formula={PROCUREMENT_CONCEPT_FORMULAS[2].formula}
                          meaning={PROCUREMENT_CONCEPT_FORMULAS[2].meaning}
                        />
                      </div>
                      <div className="mt-1 text-lg font-extrabold text-[#0B1321] sm:text-xl">
                        {displayLandedPerUnit !== null ? (
                          displayRange?.hasRange ? (
                            <span className="num text-base sm:text-lg leading-snug text-[#8A5A00]">
                              {formatVND(displayRange.confirmedPerUnit)} – {formatVND(displayRange.upperBoundPerUnit)}
                            </span>
                          ) : (
                            <span className="num whitespace-nowrap">{formatVND(displayLandedPerUnit)}</span>
                          )
                        ) : (
                          <span className="text-xs font-semibold text-[#8A5A00]">Chưa có đơn giá</span>
                        )}
                      </div>
                      {displayRange?.hasRange && (
                        <div className="mt-1 text-[11px] font-medium text-[#8A5A00]">
                          Gốc xác nhận <span className="num font-bold">{formatVND(displayRange.confirmedPerUnit)}</span>
                          {contingencyPct > 0 ? ` · Dự phòng +${contingencyPct}%` : ''}
                          {displayRange.estimatedExtraTotal > 0 ? ' · Có phí ước tính' : ''}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Cap Delta & Pressure Bar */}
                  {displayBudgetRatio !== null && (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-[#475569]">So với trần chuyển hôm nay</span>
                        <span className={`num ${displayBudgetExceeded ? 'text-[#A4202E]' : 'text-[#15803D]'}`}>
                          {displayBudgetRatio.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#DCE6F5]">
                        <div
                          className={`h-full rounded-full ${
                            displayBudgetExceeded
                              ? 'bg-[#A4202E]'
                              : budgetPct > 85
                              ? 'bg-[#F5A623]'
                              : 'bg-[#15803D]'
                          }`}
                          style={{ width: `${clampedPct}%` }}
                        />
                      </div>
                      {displayCapDelta !== null && (
                        <p
                          className={`flex items-center gap-1.5 text-xs font-semibold ${
                            displayCapDelta > 0 ? 'text-[#A4202E]' : 'text-[#15803D]'
                          }`}
                        >
                          {displayCapDelta > 0 ? (
                            <>
                              <AlertTriangle size={13} className="shrink-0" />
                              <span>
                                Lệch trần: vượt <span className="num">{formatVND(displayCapDelta)}</span>
                              </span>
                            </>
                          ) : (
                            <span>
                              Lệch trần: còn dư <span className="num">{formatVND(Math.abs(displayCapDelta))}</span>
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Multiple Deposit Variants Comparison */}
                  {r.depositVariants.length > 1 && (
                    <div className="space-y-2 rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                        <span className="font-bold text-[#0B1321]">So các biến thể đặt cọc</span>
                        <span className="text-[10px] font-medium text-[#64748B]">Bấm để chọn phương án hiển thị</span>
                      </div>
                      <div className="space-y-1.5">
                        {r.depositVariants.map((v) => {
                          const isSelectedVar = activeVariant?.id === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() =>
                                setSelectedVariantByQuote((prev) => ({ ...prev, [r.quoteId]: v.id }))
                              }
                              className={`w-full rounded-lg border p-2 text-left text-xs transition-colors ${
                                isSelectedVar
                                  ? v.exceedsCap
                                    ? 'border-2 border-[#A4202E] bg-[#FDECEE]/80'
                                    : 'border-2 border-[#0B47CF] bg-white'
                                  : v.exceedsCap
                                  ? 'border-[#F5C2C7] bg-[#FDECEE]/50 hover:bg-[#FDECEE]/75'
                                  : 'border-[#DCE6F5] bg-white hover:border-[#6BA3F5]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1 font-bold text-[#0B1321]">
                                <span className="flex items-center gap-1.5">
                                  <span>{v.label}</span>
                                  {isSelectedVar && (
                                    <span className="rounded-full bg-[#0B47CF] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                      Đang xem
                                    </span>
                                  )}
                                </span>
                                {v.exceedsCap && v.capDelta !== null && (
                                  <span className="num text-[11px] text-[#A4202E]">
                                    Vượt trần {formatVND(v.capDelta)}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 grid grid-cols-2 gap-1 text-[11px] text-[#475569]">
                                <span>
                                  Tiền cọc:{' '}
                                  <b className="num text-[#0B1321]">
                                    {v.depositAmount !== null ? formatVND(v.depositAmount) : 'Chưa rõ'}
                                  </b>
                                </span>
                                <span>
                                  Phải chuyển:{' '}
                                  <b className="num text-[#0B1321]">
                                    {v.cashRequiredToday !== null ? formatVND(v.cashRequiredToday) : 'Chưa rõ'}
                                  </b>
                                </span>
                                <span>
                                  Tổng đã biết:{' '}
                                  <b className="num text-[#0B1321]">
                                    {v.totalKnownCost !== null ? formatVND(v.totalKnownCost) : 'Chưa rõ'}
                                  </b>
                                </span>
                                <span>
                                  Đơn giá vốn:{' '}
                                  <b className="num text-[#0B1321]">
                                    {v.knownCostPerUnit !== null ? formatVND(v.knownCostPerUnit) : 'Chưa rõ'}
                                  </b>
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Compact Executive Summary Line + Expandable Breakdown Toggle */}
                  <div className="space-y-2 border-t border-[#E7EEF9] pt-3">
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-[10px] bg-[#F8FAFE] px-2.5 py-2">
                        <div className="text-[11px] text-[#64748B]">Tổng đã biết</div>
                        <div className="num mt-0.5 text-xs text-[#0B1321]">
                          {displayTotalKnown !== null ? formatVND(displayTotalKnown) : 'Chưa đủ dữ liệu'}
                        </div>
                      </div>
                      <div className="rounded-[10px] bg-[#F8FAFE] px-2.5 py-2">
                        <div className="text-[11px] text-[#64748B]">Còn trả sau</div>
                        <div className="num mt-0.5 text-xs text-[#0B1321]">
                          {displayRemainingLater !== null ? formatVND(displayRemainingLater) : 'Chưa đủ dữ liệu'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <Clock size={13} className="shrink-0 text-[#64748B]" />
                        {r.isDeliveryOnTime === null ? (
                          <span className="text-[#8A5A00]">Chưa rõ ngày giao</span>
                        ) : r.isDeliveryOnTime ? (
                          <span className="text-[#126B33]">
                            Kịp hạn (sớm <b className="num">{r.daysUntilDeadline}</b> ngày)
                          </span>
                        ) : (
                          <span className="text-[#A4202E]">
                            Trễ <b className="num">{Math.abs(r.daysUntilDeadline ?? 0)}</b> ngày
                          </span>
                        )}
                      </div>
                      {riskTotal > 0 && (
                        <span className="badge-danger text-[11px]">
                          <AlertTriangle size={11} /> {riskTotal} cảnh báo
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-expanded={isDetailsOpen}
                      onClick={() =>
                        setExpandedCardIds((prev) => ({ ...prev, [r.quoteId]: !prev[r.quoteId] }))
                      }
                      className="flex min-h-[36px] w-full items-center justify-between rounded-[10px] border border-[#E7EEF9] bg-[#F8FAFE] px-3 py-1.5 text-xs font-semibold text-[#0B47CF] transition-colors hover:border-[#BFD4F5] hover:bg-[#ECF3FE]"
                    >
                      <span>
                        {isDetailsOpen ? 'Thu gọn chi tiết chi phí' : 'Xem chi tiết chi phí, rủi ro & giải thích AI'}
                      </span>
                      {isDetailsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                  </div>

                  {isDetailsOpen && (
                  <div className="space-y-3">
                  {/* Group: Quantity, MOQ & Sweet Spot */}
                  <div className="space-y-1.5 border-t border-[#DCE6F5] pt-3">
                    <DetailRow k="Sản lượng áp dụng" v={`${r.effectiveQuantity} ${batch.unit_label}`} />
                    {r.excessMoqUnits > 0 && (
                      <div className="flex items-start gap-1.5 rounded-[10px] bg-[#FFF4DB] px-2.5 py-1.5 text-xs font-medium text-[#8A5A00]">
                        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-[#F5A623]" />
                        <span>
                          Phải nhập dư <b className="num">{r.excessMoqUnits}</b> {batch.unit_label} do vướng MOQ
                        </span>
                      </div>
                    )}
                    {r.tierSweetSpot && (
                      <div className="rounded-[10px] bg-[#E6F6EC] p-2.5 text-xs text-[#15803D]">
                        <div className="flex items-center gap-1.5 font-bold">
                          <Sparkles size={14} className="shrink-0" /> Điểm ngọt bậc giá MOQ
                        </div>
                        <p className="mt-0.5 leading-relaxed">
                          Nhập thêm <b className="num">{r.tierSweetSpot.additionalUnitsNeeded}</b> {batch.unit_label}{' '}
                          (mốc <b className="num">{r.tierSweetSpot.nextTierMinQty}</b>) để giảm còn{' '}
                          <b className="num">{formatVND(r.tierSweetSpot.nextTierUnitPrice)}</b>/SP (tiết kiệm{' '}
                          <b className="num">{formatVND(r.tierSweetSpot.unitPriceSavings)}</b>/SP).
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Group: Cost Breakdown */}
                  <div className="space-y-1 border-t border-[#DCE6F5] pt-3">
                    <DetailRow
                      k="Tiền hàng"
                      v={r.goodsCost !== null ? formatVND(r.goodsCost) : 'Chưa có đơn giá'}
                      tone={r.goodsCost === null ? 'warn' : undefined}
                    />
                    <DetailRow
                      k="Phí giao"
                      v={
                        r.freightEvaluation
                          ? r.freightEvaluation.status === 'matched' && r.freightEvaluation.freightCost !== null
                            ? formatVND(r.freightEvaluation.freightCost)
                            : r.freightEvaluation.message ?? 'Chưa xác nhận'
                          : q.shipping_status === 'confirmed' && q.shipping_fee !== null
                          ? formatVND(r.shippingCost)
                          : q.shipping_status === 'included'
                          ? 'Đã gồm trong giá'
                          : 'Chưa xác nhận'
                      }
                      tone={
                        r.freightEvaluation
                          ? r.freightEvaluation.status === 'matched'
                            ? undefined
                            : 'warn'
                          : q.shipping_status === 'unconfirmed'
                          ? 'warn'
                          : undefined
                      }
                    />
                    {r.freightEvaluation?.scenarios && (
                      <div className="rounded-[10px] border border-[#F5A623]/40 bg-[#FFF4DB] p-2 text-[11px] text-[#8A5A00]">
                        <div className="font-bold">Hai kịch bản cước (chưa rõ hãng lấy cân nào):</div>
                        <div className="mt-0.5 flex flex-wrap justify-between gap-2">
                          <span>
                            Cân thực ({r.freightEvaluation.scenarios.actualWeight.weightKg} kg):{' '}
                            <b className="num">{formatVND(r.freightEvaluation.scenarios.actualWeight.freightCost)}</b>
                          </span>
                          <span>
                            Cân quy đổi ({r.freightEvaluation.scenarios.volumetricWeight.weightKg} kg):{' '}
                            <b className="num">{formatVND(r.freightEvaluation.scenarios.volumetricWeight.freightCost)}</b>
                          </span>
                        </div>
                      </div>
                    )}
                    <DetailRow
                      k="VAT"
                      v={
                        q.vat_status === 'confirmed' && q.vat_percent !== null
                          ? formatVND(r.vatCost)
                          : q.vat_status === 'included'
                          ? 'Đã gồm trong giá'
                          : 'Chưa xác nhận'
                      }
                      tone={q.vat_status === 'unconfirmed' ? 'warn' : undefined}
                    />
                    <DetailRow
                      k="Tiền đặt cọc"
                      v={displayDepositAmount !== null ? formatVND(displayDepositAmount) : 'Chưa rõ tỷ lệ cọc'}
                      tone={displayDepositAmount === null ? 'warn' : undefined}
                    />
                    {displayBuyingAgentFee > 0 && (
                      <DetailRow k="Phí mua hộ" v={formatVND(displayBuyingAgentFee)} />
                    )}
                    <DetailRow
                      k="Tổng đã biết"
                      v={displayTotalKnown !== null ? formatVND(displayTotalKnown) : 'Chưa đủ dữ liệu'}
                      tone={displayTotalKnown === null ? 'warn' : undefined}
                    />
                    {displayRange?.hasRange && (
                      <>
                        {displayRange.contingencyAmount > 0 && (
                          <DetailRow
                            k={`Dự phòng phát sinh (${contingencyPct}%)`}
                            v={`+${formatVND(displayRange.contingencyAmount)}`}
                            tone="warn"
                          />
                        )}
                        <DetailRow
                          k="Tổng gồm ước tính & dự phòng"
                          v={`${formatVND(displayRange.upperBoundTotal)} (${formatVND(displayRange.upperBoundPerUnit)}/SP)`}
                          tone="warn"
                        />
                      </>
                    )}
                    {r.fxSensitivityRange && (
                      <DetailRow
                        k="Kịch bản tỷ giá ±3%"
                        v={`${formatVND(r.fxSensitivityRange.lowMinus3PctTotal)} – ${formatVND(r.fxSensitivityRange.highPlus3PctTotal)}`}
                      />
                    )}
                    <DetailRow
                      k="Còn trả sau"
                      v={displayRemainingLater !== null ? formatVND(displayRemainingLater) : 'Chưa đủ dữ liệu'}
                    />
                    {r.isProvisional && r.missingItems.length > 0 && (
                      <p className="pt-0.5 text-[11px] text-[#8A5A00]">
                        * Tạm tính (chưa gồm: {r.missingItems.map(formatMissingItemLabel).join(', ')})
                      </p>
                    )}
                  </div>

                  {/* Group: Unit Economics & Breakeven */}
                  {(() => {
                    const displayUnitProfit =
                      r.netSellingPricePerUnit !== null && displayLandedPerUnit !== null
                        ? r.netSellingPricePerUnit - displayLandedPerUnit
                        : r.unitGrossProfit;
                    const displayGrossMarginPct =
                      displayUnitProfit !== null &&
                      batch.expected_selling_price !== null &&
                      batch.expected_selling_price > 0
                        ? (displayUnitProfit / batch.expected_selling_price) * 100
                        : r.estimatedGrossMarginPercent;
                    const displayTotalProfit =
                      displayUnitProfit !== null ? displayUnitProfit * r.requiredQuantity : r.totalExpectedProfit;
                    const displayDepositBreakeven =
                      displayDepositAmount !== null &&
                      r.netSellingPricePerUnit !== null &&
                      r.netSellingPricePerUnit > 0
                        ? Math.ceil(displayDepositAmount / r.netSellingPricePerUnit)
                        : r.depositBreakevenUnits;
                    return (
                      <div className="space-y-1 border-t border-[#DCE6F5] pt-3">
                        <DetailRow
                          k="Lãi gộp / SP"
                          v={displayUnitProfit !== null ? formatVND(displayUnitProfit) : 'Nhập giá bán & phí sàn'}
                          tone={
                            displayUnitProfit === null ? undefined : displayUnitProfit <= 0 ? 'bad' : 'ok'
                          }
                        />
                        <DetailRow
                          k="Biên lãi gộp (%)"
                          v={
                            displayGrossMarginPct !== null
                              ? `${displayGrossMarginPct.toFixed(1)}%`
                              : 'Chưa đủ dữ liệu'
                          }
                          tone={
                            displayGrossMarginPct !== null && displayGrossMarginPct <= 0 ? 'bad' : undefined
                          }
                        />
                        <DetailRow
                          k="Tổng lãi gộp dự kiến"
                          v={displayTotalProfit !== null ? formatVND(displayTotalProfit) : 'Chưa đủ dữ liệu'}
                        />
                        <DetailRow
                          k="Sản lượng hòa vốn cọc"
                          v={
                            displayDepositBreakeven !== null
                              ? `${displayDepositBreakeven} SP đầu tiên`
                              : 'Chưa đủ dữ liệu'
                          }
                        />
                      </div>
                    );
                  })()}

                  {/* Group: Delivery & Commercial Risk Flags */}
                  <div className="space-y-2 border-t border-[#DCE6F5] pt-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Clock size={14} className="shrink-0 text-[#64748B]" />
                      {r.isDeliveryOnTime === null ? (
                        <span className="text-[#8A5A00]">Chưa xác nhận ngày giao</span>
                      ) : r.isDeliveryOnTime ? (
                        <span className="text-[#15803D]">
                          Kịp hạn — sớm <b className="num">{r.daysUntilDeadline}</b> ngày
                        </span>
                      ) : (
                        <span className="text-[#A4202E]">
                          Trễ <b className="num">{Math.abs(r.daysUntilDeadline ?? 0)}</b> ngày so với hạn chót
                        </span>
                      )}
                    </div>

                    {q.commercial_risk_flags.map((f, j) => (
                      <div
                        key={j}
                        className="flex items-start gap-1.5 rounded-[10px] bg-[#FDECEE] p-2.5 text-xs text-[#A4202E]"
                      >
                        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                        <span>
                          <b>{RISK_CATEGORY_LABELS[f.category] ?? f.category}:</b> {f.warning}
                        </span>
                      </div>
                    ))}
                    {r.disqualificationReasons.map((d, j) => (
                      <p key={j} className="text-xs font-semibold text-[#A4202E]">
                        • {d}
                      </p>
                    ))}
                    {q.user_notes && (
                      <div className="rounded-[10px] border border-[#DCE6F5] bg-[#F5F8FE] px-2.5 py-2 text-xs text-[#475569]">
                        <span className="font-semibold text-[#0B1321]">Ghi chú shop:</span> {q.user_notes}
                      </div>
                    )}

                    {/* Engine & AI-checked summary explanation */}
                    <div className="space-y-1.5 rounded-[10px] border border-[#DCE6F5] bg-[#F5F8FE] p-2.5 text-xs text-[#0B1321]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#0B47CF]">
                          {aiExplanations[r.quoteId]?.source === 'ai_verified'
                            ? 'Giải thích (đã kiểm khớp bộ tính)'
                            : 'Tóm tắt từ bộ tính'}
                        </span>
                        <button
                          type="button"
                          disabled={aiExplanations[r.quoteId]?.loading}
                          onClick={() => requestAiExplanation(r)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B47CF] hover:underline"
                        >
                          <Sparkles size={12} />
                          {aiExplanations[r.quoteId]?.loading ? 'Đang tạo...' : 'Giải thích bằng AI'}
                        </button>
                      </div>
                      <p className="leading-relaxed text-[#475569]">
                        {formatExplanationDisplay(
                          aiExplanations[r.quoteId]?.text ??
                            buildEngineExplanationText(r, batch.max_deposit_budget)
                        )}
                      </p>
                      {aiExplanations[r.quoteId]?.error && (
                        <p className="text-[11px] font-medium text-[#8A5A00]">
                          {aiExplanations[r.quoteId]?.error}
                        </p>
                      )}
                    </div>
                  </div>
                  </div>
                  )}
                </div>

                {/* Footer Actions */}
                {(() => {
                  const readiness = evaluateFinalizeReadiness({
                    documents: documents.map((d) => ({
                      id: d.id,
                      title: d.title,
                      status: d.status,
                      requiredBeforeDeposit: d.required_before_deposit,
                      quoteId: d.quote_id,
                    })),
                    quoteId: q.id,
                  });
                  return (
                    <div className="space-y-2 border-t border-[#DCE6F5] pt-3">
                      {!readiness.canFinalize && readiness.blockReason && (
                        <div className="rounded-[10px] border border-[#A4202E]/25 bg-[#FDECEE] px-2.5 py-1.5 text-[11px] font-semibold text-[#A4202E]">
                          {readiness.blockReason}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <button type="button" className="btn-ghost flex-1 text-xs sm:text-sm" onClick={() => onReview(q)}>
                          Xem và sửa
                        </button>
                        <button
                          type="button"
                          disabled={!readiness.canFinalize}
                          title={readiness.blockReason ?? undefined}
                          className={`flex-1 text-xs sm:text-sm ${
                            !readiness.canFinalize
                              ? 'btn cursor-not-allowed bg-[#CBD5E1] text-[#475569] opacity-80'
                              : chosen
                              ? 'btn bg-[#15803D] text-white hover:opacity-95'
                              : 'btn-primary'
                          }`}
                          onClick={() => readiness.canFinalize && onSelect(q.id)}
                        >
                          {!readiness.canFinalize
                            ? 'Khóa chốt (thiếu chứng từ)'
                            : chosen
                            ? 'Đã chốt chọn'
                            : 'Chốt chọn xưởng'}
                        </button>
                      </div>

                      {(onUnassign || onDelete) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {onUnassign && (
                            <button
                              type="button"
                              onClick={() => onUnassign(q)}
                              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
                            >
                              <Inbox size={14} /> Gỡ về hộp chờ
                            </button>
                          )}
                          {onDelete &&
                            (confirmDeleteId === q.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    onDelete(q);
                                  }}
                                  className="rounded-lg bg-[#A4202E] px-2.5 py-1.5 text-xs font-bold text-white hover:opacity-90"
                                >
                                  Xác nhận xóa
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F5F8FE]"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(q.id)}
                                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#A4202E] transition-colors hover:bg-[#FDECEE]"
                              >
                                <Trash2 size={14} /> Xóa báo giá
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            );
                  })}
                </div>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
