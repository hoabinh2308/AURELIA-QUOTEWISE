import {
  evaluateFinalizeReadiness,
  formatVND,
  type MaxAllowableLandedCostOutput,
  type QuoteEvaluationResult,
} from '@/lib/economics-engine';
import type {
  Batch,
  BatchDocument,
  PaymentRecord,
  Quote,
  SalesSettlementRecord,
  ShipmentRecord,
  WarehouseReceiptRecord,
} from '@/types/database';

export type BatchVerdictStatus =
  | 'empty'
  | 'finalized'
  | 'recommended'
  | 'none_qualified'
  | 'pending_only';

export type BatchNextActionType =
  | 'add_quote'
  | 'open_prep_negotiate'
  | 'review_quote'
  | 'open_prep_dossier'
  | 'finalize_quote'
  | 'open_post_timelines'
  | 'open_settlement';

export interface BatchVerdictMetrics {
  landedCostPerUnit: number | null;
  confirmedLandedCostPerUnit: number | null;
  usesUpperBound: boolean;
  unitGrossProfit: number | null;
  estimatedGrossMarginPercent: number | null;
  cashRequiredToday: number | null;
  maxDepositBudget: number | null;
  depositBudgetExceeded: boolean;
  depositOverBudgetAmount: number | null;
  maxTotalCapital: number | null;
  maxAllowableLandedCost: number | null;
  costOverCeilingPerUnit: number | null;
}

export interface BatchVerdictResult {
  status: BatchVerdictStatus;
  headline: string;
  reason: string;
  pendingNotice: string | null;
  primaryQuoteId: string | null;
  primarySupplierName: string | null;
  primaryEvaluation: QuoteEvaluationResult | null;
  metrics: BatchVerdictMetrics | null;
}

export interface BatchNextActionButton {
  ctaLabel: string;
  actionType: BatchNextActionType;
  quoteId?: string;
  focusField?: string;
}

export interface BatchNextActionItem {
  id: string;
  label: string;
  ctaLabel: string;
  actionType: BatchNextActionType;
  quoteId?: string;
  focusField?: string;
  /** Các nút phụ cùng ngữ cảnh cho cùng 1 báo giá (ví dụ gộp 'Hỏi xưởng' và 'Rà soát báo giá'). */
  secondaryActions?: BatchNextActionButton[];
}

export interface BuildBatchVerdictInput {
  batch: Pick<
    Batch,
    | 'status'
    | 'selected_quote_id'
    | 'unit_label'
    | 'max_deposit_budget'
    | 'contingency_percent'
  >;
  results: QuoteEvaluationResult[];
  ceilingCalc: Pick<
    MaxAllowableLandedCostOutput,
    'maxAllowableLandedCost' | 'breakEvenLandedCost'
  >;
}

export interface GetNextActionsInput extends BuildBatchVerdictInput {
  quotes: Array<Pick<Quote, 'id' | 'supplier_name' | 'is_reviewed_by_user'>>;
  documents?: Array<
    Pick<BatchDocument, 'id' | 'title' | 'status' | 'required_before_deposit' | 'quote_id'>
  >;
  payments?: Array<Pick<PaymentRecord, 'id' | 'paid_amount'>>;
  shipments?: Array<Pick<ShipmentRecord, 'id'>>;
  receipts?: Array<Pick<WarehouseReceiptRecord, 'id'>>;
  settlements?: Array<Pick<SalesSettlementRecord, 'id'>>;
  verdict?: BatchVerdictResult;
}

function getEffectiveUnitCost(r: QuoteEvaluationResult): {
  value: number | null;
  usesUpperBound: boolean;
} {
  if (r.landedCostRange?.hasRange) {
    return { value: r.landedCostRange.upperBoundPerUnit, usesUpperBound: true };
  }
  return { value: r.landedCostPerUnit, usesUpperBound: false };
}

function getMaxTotalCapital(r: QuoteEvaluationResult): number | null {
  if (r.landedCostRange?.hasRange) {
    return r.landedCostRange.upperBoundTotal;
  }
  return r.totalKnownCost;
}

function evaluateCandidateQualification(
  r: QuoteEvaluationResult,
  maxAllowableLandedCost: number | null,
  maxDepositBudget: number | null
) {
  const { value: unitCost, usesUpperBound } = getEffectiveUnitCost(r);
  const costOver =
    unitCost !== null && maxAllowableLandedCost !== null && unitCost > maxAllowableLandedCost
      ? unitCost - maxAllowableLandedCost
      : 0;
  const passesCost =
    unitCost !== null && (maxAllowableLandedCost === null || unitCost <= maxAllowableLandedCost);

  const hasCashLimit = maxDepositBudget !== null && maxDepositBudget > 0;
  const cashOver =
    hasCashLimit && r.depositBudgetExceeded ? (r.depositOverBudgetAmount ?? 0) : 0;
  const passesCash =
    !hasCashLimit || (r.cashRequiredToday !== null && !r.depositBudgetExceeded);

  const failCount = (passesCost ? 0 : 1) + (passesCash ? 0 : 1);
  const normalizedGap =
    (maxAllowableLandedCost && maxAllowableLandedCost > 0 ? costOver / maxAllowableLandedCost : 0) +
    (hasCashLimit && maxDepositBudget ? cashOver / maxDepositBudget : 0);

  return {
    r,
    unitCost,
    usesUpperBound,
    passesCost,
    passesCash,
    qualifies: passesCost && passesCash,
    costOver,
    cashOver,
    failCount,
    normalizedGap,
  };
}

function buildMetrics(
  r: QuoteEvaluationResult,
  maxAllowableLandedCost: number | null,
  maxDepositBudget: number | null
): BatchVerdictMetrics {
  const { value: unitCost, usesUpperBound } = getEffectiveUnitCost(r);
  const costOverCeilingPerUnit =
    unitCost !== null && maxAllowableLandedCost !== null && unitCost > maxAllowableLandedCost
      ? unitCost - maxAllowableLandedCost
      : null;

  return {
    landedCostPerUnit: unitCost,
    confirmedLandedCostPerUnit: r.landedCostRange?.confirmedPerUnit ?? r.landedCostPerUnit,
    usesUpperBound,
    unitGrossProfit: r.unitGrossProfit,
    estimatedGrossMarginPercent: r.estimatedGrossMarginPercent,
    cashRequiredToday: r.cashRequiredToday,
    maxDepositBudget,
    depositBudgetExceeded: r.depositBudgetExceeded,
    depositOverBudgetAmount: r.depositOverBudgetAmount,
    maxTotalCapital: getMaxTotalCapital(r),
    maxAllowableLandedCost,
    costOverCeilingPerUnit,
  };
}

/**
 * Làm gọn nhãn mục thiếu dữ liệu trước khi hiển thị cho chủ shop:
 * - Bỏ cụm kỹ thuật "(suy ra chưa xác nhận)" -> "(AI ước lượng, cần xác nhận)".
 * - Đổi "Quy đổi đơn vị (X -> Y)" -> "Đơn vị cần quy đổi: X -> Y".
 */
export function formatMissingItemLabel(raw: string): string {
  let text = raw.trim();
  text = text.replace(/\(\s*suy ra chưa xác nhận\s*\)/gi, '(AI ước lượng, cần xác nhận)');
  text = text.replace(/^Quy đổi đơn vị\s*\(([^)]+)\)$/i, 'Đơn vị cần quy đổi: $1');
  return text;
}

function buildPendingNotice(pendingResults: QuoteEvaluationResult[]): string | null {
  if (pendingResults.length === 0) return null;
  const missingSet: string[] = [];
  for (const r of pendingResults) {
    if (r.missingItems.length > 0) {
      for (const rawItem of r.missingItems) {
        const item = formatMissingItemLabel(rawItem);
        if (!missingSet.includes(item)) missingSet.push(item);
      }
    } else if (!missingSet.includes('chưa rà soát')) {
      missingSet.push('chưa rà soát');
    }
  }
  const detail = missingSet.slice(0, 4).join(', ');
  return `Còn ${pendingResults.length} báo giá thiếu dữ liệu (${detail}), có thể làm kết luận thay đổi.`;
}

function describeBreach(costOver: number, cashOver: number): string {
  const parts: string[] = [];
  if (costOver > 0) {
    parts.push(`vượt trần giá vốn ${formatVND(costOver)}/SP`);
  }
  if (cashOver > 0) {
    parts.push(`vượt hạn mức chuyển hôm nay ${formatVND(cashOver)}`);
  }
  return parts.join(' và ');
}

function compareQualified(
  a: ReturnType<typeof evaluateCandidateQualification>,
  b: ReturnType<typeof evaluateCandidateQualification>
): number {
  const costA = a.unitCost ?? Number.POSITIVE_INFINITY;
  const costB = b.unitCost ?? Number.POSITIVE_INFINITY;
  if (costA !== costB) return costA - costB;

  const cashA = a.r.cashRequiredToday ?? Number.POSITIVE_INFINITY;
  const cashB = b.r.cashRequiredToday ?? Number.POSITIVE_INFINITY;
  return cashA - cashB;
}

function compareNearest(
  a: ReturnType<typeof evaluateCandidateQualification>,
  b: ReturnType<typeof evaluateCandidateQualification>
): number {
  if (a.failCount !== b.failCount) return a.failCount - b.failCount;
  if (Math.abs(a.normalizedGap - b.normalizedGap) > 1e-9) {
    return a.normalizedGap - b.normalizedGap;
  }
  return compareQualified(a, b);
}

/**
 * Dựng kết luận xác định cho đợt nhập từ kết quả của economics-engine (không dùng AI, không tự viết công thức mới).
 */
export function buildBatchVerdict(input: BuildBatchVerdictInput): BatchVerdictResult {
  const { batch, results, ceilingCalc } = input;
  const maxAllowableLandedCost = ceilingCalc.maxAllowableLandedCost;
  const maxDepositBudget = batch.max_deposit_budget;
  const unitLabel = batch.unit_label || 'SP';

  if (results.length === 0) {
    return {
      status: 'empty',
      headline: 'Chưa có báo giá để kết luận',
      reason: '',
      pendingNotice: null,
      primaryQuoteId: null,
      primarySupplierName: null,
      primaryEvaluation: null,
      metrics: null,
    };
  }

  const confirmedResults = results.filter((r) => r.confirmationState === 'confirmed');
  const pendingResults = results.filter((r) => r.confirmationState === 'pending_confirmation');
  const pendingNotice = buildPendingNotice(pendingResults);

  // Trường hợp đợt đã chốt xưởng
  if (batch.status === 'selected' && batch.selected_quote_id) {
    const selectedEval = results.find((r) => r.quoteId === batch.selected_quote_id) ?? null;
    if (selectedEval) {
      const metrics = buildMetrics(selectedEval, maxAllowableLandedCost, maxDepositBudget);
      const costText =
        metrics.landedCostPerUnit !== null
          ? `${formatVND(metrics.landedCostPerUnit)}/${unitLabel}`
          : 'chưa đủ dữ liệu';
      const cashText =
        metrics.cashRequiredToday !== null ? formatVND(metrics.cashRequiredToday) : 'chưa rõ';
      return {
        status: 'finalized',
        headline: `Đã chốt: ${selectedEval.supplierName}`,
        reason: `Đã chốt phương án với giá vốn ${costText} và cần chuyển hôm nay ${cashText}. Tiếp tục theo dõi thanh toán, vận đơn và kiểm kho ở bước sau chốt.`,
        pendingNotice: null,
        primaryQuoteId: selectedEval.quoteId,
        primarySupplierName: selectedEval.supplierName,
        primaryEvaluation: selectedEval,
        metrics,
      };
    }
  }

  // Trường hợp chỉ có báo giá ở nhóm Chờ xác nhận
  if (confirmedResults.length === 0) {
    const firstPending = pendingResults[0];
    return {
      status: 'pending_only',
      headline: 'Chưa đủ dữ liệu để chọn xưởng',
      reason:
        pendingResults.length === 1
          ? 'Báo giá hiện tại đang ở nhóm Chờ xác nhận nên chưa thể kết luận giá vốn cuối cùng.'
          : `Hiện có ${pendingResults.length} báo giá đều đang ở nhóm Chờ xác nhận nên chưa thể kết luận giá vốn cuối cùng.`,
      pendingNotice,
      primaryQuoteId: firstPending.quoteId,
      primarySupplierName: firstPending.supplierName,
      primaryEvaluation: firstPending,
      metrics: buildMetrics(firstPending, maxAllowableLandedCost, maxDepositBudget),
    };
  }

  const evaluatedCandidates = confirmedResults.map((r) =>
    evaluateCandidateQualification(r, maxAllowableLandedCost, maxDepositBudget)
  );
  const qualified = evaluatedCandidates.filter((c) => c.qualifies).sort(compareQualified);

  // Trường hợp có ít nhất 1 xưởng đạt trần
  if (qualified.length > 0) {
    const winner = qualified[0];
    const others = evaluatedCandidates.filter((c) => c.r.quoteId !== winner.r.quoteId);

    const winnerCostStr =
      winner.unitCost !== null ? `${formatVND(winner.unitCost)}/${unitLabel}` : 'chưa rõ';
    const firstSentence =
      maxDepositBudget !== null && maxDepositBudget > 0
        ? `${winner.r.supplierName} có giá vốn thấp nhất (${winnerCostStr}) sau khi tính đủ cước, thuế, MOQ và nằm trong hạn mức chuyển hôm nay.`
        : `${winner.r.supplierName} có giá vốn thấp nhất (${winnerCostStr}) sau khi tính đủ cước, thuế và MOQ.`;

    // Ưu tiên nêu đối chiếu với xưởng có đơn giá niêm yết rẻ hơn nhưng tổng giá vốn cao hơn hoặc vượt hạn mức
    const cheaperUnitOther = others.find(
      (c) =>
        c.r.appliedUnitPrice !== null &&
        winner.r.appliedUnitPrice !== null &&
        c.r.appliedUnitPrice < winner.r.appliedUnitPrice
    );

    let secondSentence = '';
    if (cheaperUnitOther) {
      const otherPrice = formatVND(cheaperUnitOther.r.appliedUnitPrice!);
      const otherCost =
        cheaperUnitOther.unitCost !== null ? `${formatVND(cheaperUnitOther.unitCost)}/${unitLabel}` : null;
      const moqNote =
        cheaperUnitOther.r.excessMoqUnits > 0
          ? `, MOQ dư ${cheaperUnitOther.r.excessMoqUnits} ${unitLabel}`
          : '';
      if (cheaperUnitOther.cashOver > 0 && otherCost) {
        secondSentence = ` ${cheaperUnitOther.r.supplierName} đơn giá thấp hơn (${otherPrice}) nhưng cộng cước, thuế${moqNote} đội lên ${otherCost} và vượt hạn mức chuyển hôm nay ${formatVND(cheaperUnitOther.cashOver)}.`;
      } else if (cheaperUnitOther.cashOver > 0) {
        secondSentence = ` ${cheaperUnitOther.r.supplierName} đơn giá thấp hơn (${otherPrice}) nhưng vượt hạn mức chuyển hôm nay ${formatVND(cheaperUnitOther.cashOver)}.`;
      } else if (otherCost) {
        secondSentence = ` ${cheaperUnitOther.r.supplierName} đơn giá thấp hơn (${otherPrice}) nhưng giá vốn thực tế về kho cao hơn (${otherCost}).`;
      }
    } else if (others.length > 0) {
      const nextBest = [...others].sort(compareQualified)[0];
      if (nextBest.cashOver > 0) {
        secondSentence = ` ${nextBest.r.supplierName} vượt hạn mức chuyển hôm nay ${formatVND(nextBest.cashOver)}.`;
      } else if (nextBest.unitCost !== null) {
        secondSentence = ` Thấp hơn ${nextBest.r.supplierName} (${formatVND(nextBest.unitCost)}/${unitLabel}).`;
      }
    }

    return {
      status: 'recommended',
      headline: `Nên chọn: ${winner.r.supplierName}`,
      reason: `${firstSentence}${secondSentence}`,
      pendingNotice,
      primaryQuoteId: winner.r.quoteId,
      primarySupplierName: winner.r.supplierName,
      primaryEvaluation: winner.r,
      metrics: buildMetrics(winner.r, maxAllowableLandedCost, maxDepositBudget),
    };
  }

  // Trường hợp có xưởng đủ dữ liệu nhưng không xưởng nào đạt trần
  const nearest = [...evaluatedCandidates].sort(compareNearest)[0];
  const breachText = describeBreach(nearest.costOver, nearest.cashOver);
  const moqSuffix =
    nearest.r.excessMoqUnits > 0
      ? ` (đang phải nhập dư ${nearest.r.excessMoqUnits} ${unitLabel} do MOQ)`
      : '';

  return {
    status: 'none_qualified',
    headline: `Chưa xưởng nào đạt trần. Gần nhất: ${nearest.r.supplierName}`,
    reason: `${nearest.r.supplierName} gần đạt nhất nhưng vẫn ${breachText}${moqSuffix}. Cần đàm phán lại giá, mức cọc hoặc điều chỉnh trần của đợt nhập.`,
    pendingNotice,
    primaryQuoteId: nearest.r.quoteId,
    primarySupplierName: nearest.r.supplierName,
    primaryEvaluation: nearest.r,
    metrics: buildMetrics(nearest.r, maxAllowableLandedCost, maxDepositBudget),
  };
}

/**
 * Tạo danh sách tối đa 3 việc tiếp theo kèm nút hành động theo dữ liệu thực tế và giai đoạn của đợt nhập.
 */
export function getNextActions(input: GetNextActionsInput): BatchNextActionItem[] {
  const {
    batch,
    results,
    quotes,
    documents = [],
    payments = [],
    shipments = [],
    receipts = [],
    settlements = [],
  } = input;

  // Đợt chưa có báo giá
  if (results.length === 0 || quotes.length === 0) {
    return [
      {
        id: 'add-first-quote',
        label: 'Thêm báo giá đầu tiên để so sánh giá vốn thực tế và tiền cần chuyển hôm nay.',
        ctaLabel: 'Thêm báo giá đầu tiên',
        actionType: 'add_quote',
      },
    ];
  }

  const verdict = input.verdict ?? buildBatchVerdict(input);

  // Giai đoạn đã chốt: lần lượt Thanh toán cọc -> Vận đơn -> Kiểm kho -> Sao kê
  if (batch.status === 'selected' && batch.selected_quote_id) {
    const postActions: BatchNextActionItem[] = [];
    const hasPaidDeposit = payments.some((p) => Number(p.paid_amount) > 0);
    if (payments.length === 0 || !hasPaidDeposit) {
      postActions.push({
        id: 'record-deposit-payment',
        label: 'Ghi nhận khoản thanh toán cọc đã chuyển cho xưởng.',
        ctaLabel: 'Ghi thanh toán cọc',
        actionType: 'open_post_timelines',
      });
    }
    if (shipments.length === 0) {
      postActions.push({
        id: 'record-shipment',
        label: 'Cập nhật mã vận đơn để theo dõi tiến độ giao hàng về kho.',
        ctaLabel: 'Ghi vận đơn',
        actionType: 'open_post_timelines',
      });
    }
    if (receipts.length === 0) {
      postActions.push({
        id: 'record-warehouse-receipt',
        label: 'Nhập phiếu kiểm kho số lượng hàng dùng được khi nhận hàng.',
        ctaLabel: 'Nhập kiểm kho',
        actionType: 'open_post_timelines',
      });
    }
    if (settlements.length === 0) {
      postActions.push({
        id: 'record-sales-settlement',
        label: 'Nhập sao kê sàn để đối chiếu lãi đóng góp thực tế của lô.',
        ctaLabel: 'Nhập sao kê',
        actionType: 'open_settlement',
      });
    }
    if (postActions.length === 0) {
      postActions.push({
        id: 'review-settlement-profit',
        label: 'Xem tổng hợp lãi đóng góp thực tế ở mục Quyết toán.',
        ctaLabel: 'Xem quyết toán',
        actionType: 'open_settlement',
      });
    }
    return postActions.slice(0, 3);
  }

  // Giai đoạn chưa chốt: ưu tiên chứng từ chặn chốt, hỏi xưởng / bổ sung báo giá thiếu, và Chốt chọn xưởng
  const actions: BatchNextActionItem[] = [];
  const readiness = evaluateFinalizeReadiness({
    documents: documents.map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      requiredBeforeDeposit: d.required_before_deposit,
      quoteId: d.quote_id,
    })),
    quoteId: verdict.primaryQuoteId,
  });

  if (!readiness.canFinalize && readiness.blockingDocuments.length > 0) {
    const docTitles = readiness.blockingDocuments
      .slice(0, 2)
      .map((d) => d.title)
      .join(', ');
    actions.push({
      id: 'reconcile-blocking-docs',
      label: `Đối chiếu ${readiness.blockingDocuments.length} chứng từ bắt buộc trước khi cọc (${docTitles}).`,
      ctaLabel: 'Mở hồ sơ chứng từ',
      actionType: 'open_prep_dossier',
    });
  }

  const pendingResults = results.filter((r) => r.confirmationState === 'pending_confirmation');
  if (pendingResults.length > 0) {
    const firstPending = pendingResults[0];
    const missingSummary =
      firstPending.missingItems.length > 0
        ? firstPending.missingItems.slice(0, 3).map(formatMissingItemLabel).join(', ')
        : 'thông tin chưa xác nhận';

    // Gộp các việc cùng nói về 1 báo giá thành 1 mục duy nhất có 2 nút: 'Hỏi xưởng' và 'Rà soát báo giá'
    if (firstPending.negotiationQuestions.length > 0) {
      actions.push({
        id: `pending-${firstPending.quoteId}`,
        label: `Làm rõ và cập nhật số liệu cho ${firstPending.supplierName}: ${missingSummary}.`,
        ctaLabel: 'Hỏi xưởng',
        actionType: 'open_prep_negotiate',
        quoteId: firstPending.quoteId,
        secondaryActions: [
          {
            ctaLabel: 'Rà soát báo giá',
            actionType: 'review_quote',
            quoteId: firstPending.quoteId,
          },
        ],
      });
    } else {
      actions.push({
        id: `pending-${firstPending.quoteId}`,
        label: `Rà soát và xác nhận số liệu cho ${firstPending.supplierName}: ${missingSummary}.`,
        ctaLabel: 'Rà soát báo giá',
        actionType: 'review_quote',
        quoteId: firstPending.quoteId,
        secondaryActions: [
          {
            ctaLabel: 'Hỏi xưởng',
            actionType: 'open_prep_negotiate',
            quoteId: firstPending.quoteId,
          },
        ],
      });
    }
  } else if (verdict.status === 'none_qualified' && verdict.primaryEvaluation) {
    actions.push({
      id: `negotiate-${verdict.primaryEvaluation.quoteId}`,
      label: `Nhắn đàm phán với ${verdict.primaryEvaluation.supplierName} để kéo giá vốn hoặc mức cọc về trong trần.`,
      ctaLabel: 'Hỏi xưởng',
      actionType: 'open_prep_negotiate',
      quoteId: verdict.primaryEvaluation.quoteId,
    });
  }

  // Luôn giữ chỗ cho nút "Chốt chọn xưởng" khi có phương án đủ điều kiện (và không bị chặn chứng từ)
  const finalizeAction: BatchNextActionItem | null =
    verdict.status === 'recommended' && verdict.primaryQuoteId && readiness.canFinalize
      ? {
          id: `finalize-${verdict.primaryQuoteId}`,
          label: `Chốt chọn ${verdict.primarySupplierName} và đóng băng phương án v1.`,
          ctaLabel: 'Chốt chọn xưởng',
          actionType: 'finalize_quote',
          quoteId: verdict.primaryQuoteId,
        }
      : null;

  // Nếu còn chỗ trống và có thêm báo giá KHÁC ở nhóm Chờ xác nhận, gộp thành 1 mục riêng cho báo giá đó
  const maxBeforeFinalize = finalizeAction ? 2 : 3;
  for (const extraPending of pendingResults.slice(1)) {
    if (actions.length >= maxBeforeFinalize) break;
    const alreadyCovered = actions.some((a) => a.quoteId === extraPending.quoteId);
    if (alreadyCovered) continue;
    const extraMissing =
      extraPending.missingItems.length > 0
        ? extraPending.missingItems.slice(0, 3).map(formatMissingItemLabel).join(', ')
        : 'thông tin chưa xác nhận';
    actions.push({
      id: `pending-${extraPending.quoteId}`,
      label: `Làm rõ và cập nhật số liệu cho ${extraPending.supplierName}: ${extraMissing}.`,
      ctaLabel: 'Hỏi xưởng',
      actionType: 'open_prep_negotiate',
      quoteId: extraPending.quoteId,
      secondaryActions: [
        {
          ctaLabel: 'Rà soát báo giá',
          actionType: 'review_quote',
          quoteId: extraPending.quoteId,
        },
      ],
    });
  }

  if (finalizeAction) {
    actions.push(finalizeAction);
  }

  return actions.slice(0, 3);
}
