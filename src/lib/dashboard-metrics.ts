import {
  calculateActualUnitCostAndVariance,
  calculateContributionMargin,
  detectCarrierDeliveredWarehouseZeroDiscrepancies,
  evaluateIncidentsSummary,
  evaluatePostFinalizeTimelines,
  evaluateSalesSettlements,
} from '@/lib/economics-engine';
import type {
  Batch,
  BatchCommitment,
  BatchDocument,
  IncidentRecord,
  PaymentRecord,
  PlanVersion,
  Quote,
  SalesSettlementRecord,
  ShipmentEventRecord,
  ShipmentRecord,
  WarehouseReceiptRecord,
} from '@/types/database';

export interface DashboardLatestSettledBatchMargin {
  batchId: string;
  batchTitle: string;
  settledCount: number;
  totalSettledAmount: number;
  actualConfirmedUnitCost: number | null;
  contributionMargin: number | null;
  statusLabel: string;
}

export interface DashboardMetricsResult {
  cashDueNext7DaysTotal: number | null;
  cashDueNext7DaysCount: number;
  pendingDeliveryOrReceivingCount: number;
  carrierDeliveredZeroCount: number;
  reconciliationNeededCount: number;
  awaitingConfirmationQuotesCount: number;
  inboxQuotesCount: number;
  latestSettledBatchMargin: DashboardLatestSettledBatchMargin | null;
}

function addDaysYmd(ymd: string, days: number): string {
  const parts = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return dt.toISOString().slice(0, 10);
}

export function isQuoteAwaitingConfirmation(
  q: Pick<Quote, 'is_reviewed_by_user' | 'ai_ambiguities' | 'field_provenance'>
): boolean {
  if (!q.is_reviewed_by_user || (q.ai_ambiguities?.length ?? 0) > 0) return true;
  const prov = q.field_provenance ?? {};
  return Object.values(prov).some((entry) => entry.certainty === 'inferred' && !entry.confirmed_by_user);
}

/**
 * Tìm đích mở từ thẻ KPI "Phương án Chờ xác nhận" trên Tổng quan:
 * ưu tiên mở đúng đợt đầu tiên có báo giá chờ xác nhận (Bước 1, cuộn tới nhóm "Chờ xác nhận");
 * chỉ về hộp chờ khi không có báo giá chờ xác nhận nào gắn với đợt hiện có.
 */
export function resolveAwaitingConfirmationHref(
  batches: ReadonlyArray<Pick<Batch, 'id'>>,
  quotes: ReadonlyArray<Pick<Quote, 'batch_id' | 'is_reviewed_by_user' | 'ai_ambiguities' | 'field_provenance'>>
): string {
  const awaitingQuotes = (quotes ?? []).filter((q) => isQuoteAwaitingConfirmation(q));
  if (awaitingQuotes.length === 0) {
    return '/cong-viec';
  }

  const batchIdsWithAwaiting = new Set<string>();
  for (const q of awaitingQuotes) {
    if (q.batch_id) batchIdsWithAwaiting.add(q.batch_id);
  }

  for (const b of batches ?? []) {
    if (batchIdsWithAwaiting.has(b.id)) {
      return `/batches/${b.id}?tab=compare&section=unconfirmed`;
    }
  }

  const firstAttached = awaitingQuotes.find((q) => Boolean(q.batch_id));
  if (firstAttached?.batch_id) {
    return `/batches/${firstAttached.batch_id}?tab=compare&section=unconfirmed`;
  }

  return '/cong-viec?tab=inbox';
}

/**
 * Mục 2.8: Tổng hợp số liệu thật cho Tổng quan từ DB và `economics-engine`.
 * Không bao giờ điền sẵn 0 giả; trả null khi chưa có dữ liệu quyết toán hay lịch trả 7 ngày tới.
 */
export function computeDashboardMetrics(input: {
  nowIso?: string;
  batches: ReadonlyArray<Batch>;
  quotes: ReadonlyArray<Quote>;
  payments: ReadonlyArray<PaymentRecord>;
  shipments: ReadonlyArray<ShipmentRecord>;
  shipmentEvents: ReadonlyArray<ShipmentEventRecord>;
  receipts: ReadonlyArray<WarehouseReceiptRecord>;
  incidents: ReadonlyArray<IncidentRecord>;
  documents: ReadonlyArray<BatchDocument>;
  commitments: ReadonlyArray<BatchCommitment>;
  settlements: ReadonlyArray<SalesSettlementRecord>;
  planVersions?: ReadonlyArray<PlanVersion>;
}): DashboardMetricsResult {
  const todayYmd = (input.nowIso ?? new Date().toISOString()).slice(0, 10);
  const plus7Ymd = addDaysYmd(todayYmd, 7);

  let cashDueNext7DaysTotal = 0;
  let cashDueNext7DaysCount = 0;
  for (const p of input.payments ?? []) {
    if (p.status === 'paid' || !p.due_date) continue;
    const dueYmd = p.due_date.slice(0, 10);
    if (dueYmd >= todayYmd && dueYmd <= plus7Ymd) {
      const rem = Math.max(0, Number(p.payable_amount) - Number(p.paid_amount));
      if (rem > 0) {
        cashDueNext7DaysTotal += rem;
        cashDueNext7DaysCount += 1;
      }
    }
  }

  const discrepancies = detectCarrierDeliveredWarehouseZeroDiscrepancies({
    shipments: (input.shipments ?? []).map((s) => ({
      id: s.id,
      trackingCode: s.tracking_code,
      carrierName: s.carrier_name,
      currentMilestone: s.current_milestone,
      carrierMarkedDelivered: s.carrier_marked_delivered,
      completedAt: s.completed_at,
    })),
    shipmentEvents: (input.shipmentEvents ?? []).map((e) => ({
      id: e.id,
      shipmentId: e.shipment_id,
      eventDedupKey: e.event_dedup_key,
      eventType: e.event_type,
    })),
    receipts: (input.receipts ?? []).map((r) => ({
      id: r.id,
      shipmentId: r.shipment_id,
      eventDedupKey: r.event_dedup_key,
      expectedQty: r.expected_qty,
      receivedQty: r.received_qty,
      missingQty: r.missing_qty,
      damagedQty: r.damaged_qty,
      usableQty: r.usable_qty,
      confirmedByUser: r.confirmed_by_user,
      confirmedAt: r.confirmed_at,
    })),
  });

  const activeShipmentsCount = (input.shipments ?? []).filter(
    (s) => s.completed_at === null && s.current_milestone !== 'warehouse_received'
  ).length;
  const standalonePendingReceiptsCount = (input.receipts ?? []).filter(
    (r) => !r.confirmed_by_user && !r.shipment_id
  ).length;
  const pendingDeliveryOrReceivingCount = activeShipmentsCount + standalonePendingReceiptsCount;

  const openIncidentsCount = (input.incidents ?? []).filter(
    (inc) => inc.status === 'open' || inc.status === 'negotiating'
  ).length;
  const unverifiedDocsCount = (input.documents ?? []).filter(
    (doc) => doc.status !== 'reconciled'
  ).length;
  const unconfirmedCommitmentsCount = (input.commitments ?? []).filter(
    (c) => !c.confirmed_by_user
  ).length;

  const reconciliationNeededCount =
    discrepancies.length + openIncidentsCount + unverifiedDocsCount + unconfirmedCommitmentsCount;

  const inboxQuotesCount = (input.quotes ?? []).filter((q) => q.batch_id === null).length;

  const awaitingConfirmationQuotesCount = (input.quotes ?? []).filter((q) =>
    isQuoteAwaitingConfirmation(q)
  ).length;

  // Lãi đóng góp lô gần nhất khi đã có quyết toán
  const orderedBatches = [...(input.batches ?? [])].sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at)
  );

  let latestSettledBatchMargin: DashboardLatestSettledBatchMargin | null = null;
  for (const batch of orderedBatches) {
    const batchSettlements = (input.settlements ?? []).filter((s) => s.batch_id === batch.id);
    if (batchSettlements.length === 0) continue;

    const settledEval = evaluateSalesSettlements(
      batchSettlements.map((s) => ({
        id: s.id,
        orderRef: s.order_ref,
        soldQty: s.sold_qty,
        customerPaidAmount: s.customer_paid_amount,
        platformSubsidyAmount: s.platform_subsidy_amount,
        settlementAmount: s.settlement_amount,
        commissionSettingPercent: s.commission_setting_percent,
        commissionDisplayedPercent: s.commission_displayed_percent,
        commissionActualAmount: s.commission_actual_amount,
        adsCostAmount: s.ads_cost_amount,
        externalAdsCostAmount: s.external_ads_cost_amount,
        refundAmount: s.refund_amount,
        packagingCostAmount: s.packaging_cost_amount,
        otherSellingCostAmount: s.other_selling_cost_amount,
      }))
    );

    if (settledEval.settledCount === 0) continue;

    const batchPayments = (input.payments ?? []).filter((p) => p.batch_id === batch.id);
    const batchReceipts = (input.receipts ?? []).filter((r) => r.batch_id === batch.id);
    const batchIncidents = (input.incidents ?? []).filter((i) => i.batch_id === batch.id);

    const postSummary = evaluatePostFinalizeTimelines({
      payments: batchPayments.map((p) => ({
        id: p.id,
        milestoneLabel: p.milestone_label,
        payableAmount: Number(p.payable_amount),
        paidAmount: Number(p.paid_amount),
        taxAndFeeScope: p.tax_and_fee_scope,
        taxAndFeeIncludedAmount:
          p.tax_and_fee_included_amount !== null ? Number(p.tax_and_fee_included_amount) : null,
        status: p.status,
      })),
      shipments: [],
      shipmentEvents: [],
      receipts: batchReceipts.map((r) => ({
        id: r.id,
        shipmentId: r.shipment_id,
        eventDedupKey: r.event_dedup_key,
        expectedQty: r.expected_qty,
        receivedQty: r.received_qty,
        missingQty: r.missing_qty,
        damagedQty: r.damaged_qty,
        usableQty: r.usable_qty,
        confirmedByUser: r.confirmed_by_user,
        confirmedAt: r.confirmed_at,
      })),
    });

    const incSummary = evaluateIncidentsSummary(
      batchIncidents.map((inc) => ({
        id: inc.id,
        sourceKind: inc.source_kind,
        status: inc.status,
        missingOrDamagedQty: inc.missing_or_damaged_qty,
        actualExtraCost: inc.actual_extra_cost,
        carrierOfferedAmount: inc.carrier_offered_amount,
        shopAcceptedAmount: inc.shop_accepted_amount,
        receivedCompensationAmount: inc.received_compensation_amount,
        payoutProofRef: inc.payout_proof_ref,
      }))
    );

    const costRes = calculateActualUnitCostAndVariance({
      confirmedPaidTotal: postSummary.paymentSummary.totalPaid,
      remainingUnpaidTotal: postSummary.paymentSummary.remainingPayable,
      incidentExtraCostTotal: incSummary.totalActualExtraCost,
      verifiedReceivedCompensationTotal: incSummary.totalReceivedCompensation,
      allocatedConsolidatedFreightTotal: 0,
      sellableUnitsFromConfirmedReceipts: postSummary.sellableInventoryAdded,
      budgetedTotalKnown: null,
      budgetedUnitCostMin: null,
      budgetedUnitCostMax: null,
    });

    const settledUnits = settledEval.rows
      .filter((r) => r.canInferProfit)
      .reduce((sum, r) => sum + (r.soldQty ?? 1), 0);

    const marginRes = calculateContributionMargin({
      settlementAmount: settledEval.totalSettledAmount,
      cogs:
        costRes.actualConfirmedUnitCost !== null && settledUnits > 0
          ? costRes.actualConfirmedUnitCost * settledUnits
          : null,
      externalAdsCost: settledEval.totalExternalAdsCost,
      packagingCost: settledEval.totalPackagingCost,
      otherSellingCost: settledEval.totalOtherSellingCost,
    });

    latestSettledBatchMargin = {
      batchId: batch.id,
      batchTitle: batch.title,
      settledCount: settledEval.settledCount,
      totalSettledAmount: settledEval.totalSettledAmount,
      actualConfirmedUnitCost: costRes.actualConfirmedUnitCost,
      contributionMargin: marginRes.contributionMargin,
      statusLabel: marginRes.statusLabel,
    };
    break;
  }

  return {
    cashDueNext7DaysTotal: cashDueNext7DaysCount > 0 ? cashDueNext7DaysTotal : null,
    cashDueNext7DaysCount,
    pendingDeliveryOrReceivingCount,
    carrierDeliveredZeroCount: discrepancies.length,
    reconciliationNeededCount,
    awaitingConfirmationQuotesCount,
    inboxQuotesCount,
    latestSettledBatchMargin,
  };
}
