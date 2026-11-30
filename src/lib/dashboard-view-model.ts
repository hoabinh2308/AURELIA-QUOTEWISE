import {
  calculateActualUnitCostAndVariance,
  calculateContributionMargin,
  calculateRequiredQuantity,
  detectCarrierDeliveredWarehouseZeroDiscrepancies,
  evaluateIncidentsSummary,
  evaluatePostFinalizeTimelines,
  evaluateSalesSettlements,
  formatVND,
} from '@/lib/economics-engine';
import type {
  Batch,
  BatchCommitment,
  BatchDocument,
  IncidentRecord,
  PaymentRecord,
  Quote,
  SalesSettlementRecord,
  ShipmentEventRecord,
  ShipmentRecord,
  WarehouseReceiptRecord,
} from '@/types/database';

export type DashboardTimeframe = 'all' | '7d' | '30d';

export interface CashDueDayItem {
  id: string;
  batchId: string;
  label: string;
  amount: number;
}

export interface CashDueDayPoint {
  ymd: string;
  shortLabel: string;
  weekdayLabel: string;
  fullDateLabel: string;
  amount: number;
  count: number;
  items: CashDueDayItem[];
}

export interface CashDue7DaysSeries {
  hasData: boolean;
  totalAmount: number;
  totalCount: number;
  maxAmount: number;
  days: CashDueDayPoint[];
}

export interface BatchStatusSegment {
  status: Batch['status'];
  label: string;
  count: number;
  percentage: number;
  color: string;
}

export interface BatchStatusDistribution {
  hasData: boolean;
  total: number;
  segments: BatchStatusSegment[];
}

export interface SettledBatchMarginPoint {
  batchId: string;
  batchTitle: string;
  shortTitle: string;
  settledCount: number;
  contributionMargin: number;
  totalSettledAmount: number;
}

export interface SettledBatchesMarginSeries {
  hasData: boolean;
  points: SettledBatchMarginPoint[];
  totalMargin: number;
  maxAbsMargin: number;
}

export type BatchStepKey = 'quote' | 'selected' | 'deposit' | 'shipping' | 'received' | 'settled';

export interface BatchStepState {
  key: BatchStepKey;
  label: string;
  completed: boolean;
  current: boolean;
}

export interface BatchProgressRow {
  batch: Batch;
  requiredQty: number;
  quotesCount: number;
  steps: BatchStepState[];
  completedSteps: number;
  totalSteps: number;
}

export interface PriorityItem {
  id: string;
  severity: 'danger' | 'warn' | 'info';
  categoryLabel: string;
  title: string;
  detail: string;
  href: string;
}

export interface PriorityQueueResult {
  items: PriorityItem[];
  totalCount: number;
}

export type ActivityKind =
  | 'batch'
  | 'quote'
  | 'payment'
  | 'shipment'
  | 'receipt'
  | 'incident'
  | 'settlement';

export interface ActivityItem {
  id: string;
  timestamp: string;
  dateLabel: string;
  kind: ActivityKind;
  kindLabel: string;
  title: string;
  detail: string;
  href: string;
}

const WEEKDAY_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

const STATUS_DISPLAY: Record<Batch['status'], { label: string; color: string }> = {
  open: { label: 'Đang thu thập', color: '#2A68DE' },
  negotiating: { label: 'Đang đàm phán', color: '#C9A96E' },
  selected: { label: 'Đã chốt xưởng', color: '#15803D' },
  archived: { label: 'Đã lưu trữ', color: '#94A3B8' },
};

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function getWeekdayVi(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAY_VI[dt.getUTCDay()] ?? '';
}

export function formatShortDateVi(isoOrYmd: string | null | undefined): string {
  if (!isoOrYmd) return 'Chưa đặt hạn';
  const ymd = isoOrYmd.slice(0, 10);
  const parts = ymd.split('-');
  if (parts.length !== 3) return isoOrYmd;
  return `${parts[2]}/${parts[1]}`;
}

export function formatFullDateVi(isoOrYmd: string | null | undefined): string {
  if (!isoOrYmd) return 'Chưa đặt hạn';
  const ymd = isoOrYmd.slice(0, 10);
  const parts = ymd.split('-');
  if (parts.length !== 3) return isoOrYmd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatRelativeDateVi(iso: string, nowIso?: string): string {
  const todayYmd = (nowIso ?? new Date().toISOString()).slice(0, 10);
  const targetYmd = iso.slice(0, 10);
  const [ty, tm, td] = todayYmd.split('-').map(Number);
  const [iy, im, id] = targetYmd.split('-').map(Number);
  const diffDays = Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(iy, im - 1, id)) / (24 * 60 * 60 * 1000)
  );
  if (diffDays <= 0) return 'Hôm nay';
  if (diffDays === 1) return 'Hôm qua';
  if (diffDays < 7) return `${diffDays} ngày trước`;
  return formatShortDateVi(iso);
}

function formatViDecimal(num: number): string {
  const rounded = Math.round(num * 10) / 10;
  return rounded.toLocaleString('vi-VN', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
    maximumFractionDigits: 1,
  });
}

/**
 * Định dạng tiền VND rút gọn dễ nhìn lướt (vd: 12,5 tr; 850 nghìn; 3.000 đ).
 * Giá trị đầy đủ luôn hiển thị qua formatVND khi hover hoặc ở bảng chi tiết.
 */
export function formatCompactVND(value: number): string {
  if (!Number.isFinite(value)) return 'Chưa xác định';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs >= 1_000_000_000) {
    return `${sign}${formatViDecimal(abs / 1_000_000_000)} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${formatViDecimal(abs / 1_000_000)} tr`;
  }
  if (abs >= 100_000) {
    return `${sign}${Math.round(abs / 1_000).toLocaleString('vi-VN')} nghìn`;
  }
  return formatVND(value);
}

export function filterByTimeframe<T>(
  rows: ReadonlyArray<T>,
  getIso: (row: T) => string | null | undefined,
  timeframe: DashboardTimeframe,
  nowIso?: string
): T[] {
  if (timeframe === 'all') return [...rows];
  const todayYmd = (nowIso ?? new Date().toISOString()).slice(0, 10);
  const daysBack = timeframe === '7d' ? 6 : 29;
  const cutoffYmd = addDaysYmd(todayYmd, -daysBack);
  return rows.filter((row) => {
    const iso = getIso(row);
    if (!iso) return false;
    return iso.slice(0, 10) >= cutoffYmd;
  });
}

/**
 * Biểu đồ cột: tiền cần chuyển theo từng ngày trong 7 ngày tới (cố định, khớp computeDashboardMetrics).
 */
export function buildCashDue7DaysSeries(
  payments: ReadonlyArray<PaymentRecord>,
  nowIso?: string
): CashDue7DaysSeries {
  const todayYmd = (nowIso ?? new Date().toISOString()).slice(0, 10);
  const plus7Ymd = addDaysYmd(todayYmd, 7);

  const dayMap = new Map<string, CashDueDayPoint>();
  const days: CashDueDayPoint[] = [];

  for (let offset = 0; offset <= 7; offset += 1) {
    const ymd = addDaysYmd(todayYmd, offset);
    const point: CashDueDayPoint = {
      ymd,
      shortLabel: offset === 0 ? 'Hôm nay' : formatShortDateVi(ymd),
      weekdayLabel: getWeekdayVi(ymd),
      fullDateLabel: formatFullDateVi(ymd),
      amount: 0,
      count: 0,
      items: [],
    };
    dayMap.set(ymd, point);
    days.push(point);
  }

  let totalAmount = 0;
  let totalCount = 0;

  for (const p of payments) {
    if (p.status === 'paid' || !p.due_date) continue;
    const dueYmd = p.due_date.slice(0, 10);
    if (dueYmd < todayYmd || dueYmd > plus7Ymd) continue;
    const remaining = Math.max(0, Number(p.payable_amount) - Number(p.paid_amount));
    if (remaining <= 0) continue;

    const bucket = dayMap.get(dueYmd);
    if (!bucket) continue;
    bucket.amount += remaining;
    bucket.count += 1;
    bucket.items.push({
      id: p.id,
      batchId: p.batch_id,
      label: p.milestone_label || 'Khoản thanh toán',
      amount: remaining,
    });
    totalAmount += remaining;
    totalCount += 1;
  }

  const maxAmount = days.reduce((max, d) => Math.max(max, d.amount), 0);

  return {
    hasData: totalCount > 0 && totalAmount > 0,
    totalAmount,
    totalCount,
    maxAmount,
    days,
  };
}

/**
 * Biểu đồ donut: tỷ trọng trạng thái các đợt nhập hàng thật.
 */
export function buildBatchStatusDistribution(
  batches: ReadonlyArray<Batch>
): BatchStatusDistribution {
  const total = batches.length;
  if (total === 0) {
    return { hasData: false, total: 0, segments: [] };
  }

  const order: Batch['status'][] = ['open', 'negotiating', 'selected', 'archived'];
  const counts = new Map<Batch['status'], number>();
  for (const b of batches) {
    counts.set(b.status, (counts.get(b.status) ?? 0) + 1);
  }

  const segments: BatchStatusSegment[] = [];
  for (const status of order) {
    const count = counts.get(status) ?? 0;
    if (count <= 0) continue;
    segments.push({
      status,
      label: STATUS_DISPLAY[status].label,
      count,
      percentage: Math.round((count / total) * 100),
      color: STATUS_DISPLAY[status].color,
    });
  }

  return { hasData: segments.length > 0, total, segments };
}

function truncateLabel(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1)).trim()}…`;
}

/**
 * Biểu đồ cột: lãi đóng góp giữa các lô đã quyết toán (chỉ tính lô có đủ dữ liệu quyết toán và giá vốn xác nhận).
 */
export function buildSettledBatchesMarginSeries(input: {
  batches: ReadonlyArray<Batch>;
  settlements: ReadonlyArray<SalesSettlementRecord>;
  payments: ReadonlyArray<PaymentRecord>;
  receipts: ReadonlyArray<WarehouseReceiptRecord>;
  incidents: ReadonlyArray<IncidentRecord>;
}): SettledBatchesMarginSeries {
  const orderedBatches = [...input.batches].sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at)
  );

  const points: SettledBatchMarginPoint[] = [];

  for (const batch of orderedBatches) {
    const batchSettlements = input.settlements.filter((s) => s.batch_id === batch.id);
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

    const batchPayments = input.payments.filter((p) => p.batch_id === batch.id);
    const batchReceipts = input.receipts.filter((r) => r.batch_id === batch.id);
    const batchIncidents = input.incidents.filter((i) => i.batch_id === batch.id);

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

    if (marginRes.contributionMargin === null) continue;

    points.push({
      batchId: batch.id,
      batchTitle: batch.title,
      shortTitle: truncateLabel(batch.title, 14),
      settledCount: settledEval.settledCount,
      contributionMargin: marginRes.contributionMargin,
      totalSettledAmount: settledEval.totalSettledAmount,
    });
  }

  const limited = points.slice(0, 6);
  const totalMargin = limited.reduce((sum, p) => sum + p.contributionMargin, 0);
  const maxAbsMargin = limited.reduce((max, p) => Math.max(max, Math.abs(p.contributionMargin)), 0);

  return {
    hasData: limited.length > 0,
    points: limited,
    totalMargin,
    maxAbsMargin,
  };
}

/**
 * 6 mốc tiến độ thật có dữ liệu trong DB: Báo giá → Chốt xưởng → Cọc → Giao → Nhận → Quyết toán.
 * (Bước "Sản xuất" chưa có trường dữ liệu riêng trong bảng shipments nên không suy diễn.)
 */
export function buildBatchProgressRows(input: {
  batches: ReadonlyArray<Batch>;
  quotes: ReadonlyArray<Quote>;
  payments: ReadonlyArray<PaymentRecord>;
  shipments: ReadonlyArray<ShipmentRecord>;
  receipts: ReadonlyArray<WarehouseReceiptRecord>;
  settlements: ReadonlyArray<SalesSettlementRecord>;
  limit?: number;
}): BatchProgressRow[] {
  const limit = input.limit ?? 6;
  return input.batches.slice(0, limit).map((batch) => {
    const batchQuotes = input.quotes.filter((q) => q.batch_id === batch.id);
    const batchPayments = input.payments.filter((p) => p.batch_id === batch.id);
    const batchShipments = input.shipments.filter((s) => s.batch_id === batch.id);
    const batchReceipts = input.receipts.filter((r) => r.batch_id === batch.id);
    const batchSettlements = input.settlements.filter((s) => s.batch_id === batch.id);

    const rawFlags: Array<{ key: BatchStepKey; label: string; completed: boolean }> = [
      { key: 'quote', label: 'Báo giá', completed: batchQuotes.length > 0 },
      {
        key: 'selected',
        label: 'Chốt xưởng',
        completed: batch.status === 'selected' || Boolean(batch.selected_quote_id),
      },
      {
        key: 'deposit',
        label: 'Cọc',
        completed: batchPayments.some((p) => Number(p.paid_amount) > 0),
      },
      { key: 'shipping', label: 'Giao', completed: batchShipments.length > 0 },
      {
        key: 'received',
        label: 'Nhận',
        completed: batchReceipts.some((r) => r.confirmed_by_user),
      },
      {
        key: 'settled',
        label: 'Quyết toán',
        completed: batchSettlements.some((s) => s.settlement_status === 'settled'),
      },
    ];

    const firstIncompleteIndex = rawFlags.findIndex((s) => !s.completed);
    const steps: BatchStepState[] = rawFlags.map((step, idx) => ({
      ...step,
      current: firstIncompleteIndex === idx,
    }));

    const completedSteps = steps.filter((s) => s.completed).length;

    return {
      batch,
      requiredQty: calculateRequiredQuantity(batch.target_quantity, batch.usable_inventory),
      quotesCount: batchQuotes.length,
      steps,
      completedSteps,
      totalSteps: steps.length,
    };
  });
}

/**
 * Việc cần ưu tiên thật từ sai lệch vận đơn, sự cố đang mở, chứng từ/cam kết chưa rà, báo giá chờ xác nhận và lịch trả 7 ngày tới.
 */
export function buildPriorityQueue(input: {
  batches: ReadonlyArray<Batch>;
  quotes: ReadonlyArray<Quote>;
  payments: ReadonlyArray<PaymentRecord>;
  shipments: ReadonlyArray<ShipmentRecord>;
  shipmentEvents: ReadonlyArray<ShipmentEventRecord>;
  receipts: ReadonlyArray<WarehouseReceiptRecord>;
  incidents: ReadonlyArray<IncidentRecord>;
  documents: ReadonlyArray<BatchDocument>;
  commitments: ReadonlyArray<BatchCommitment>;
  nowIso?: string;
}): PriorityQueueResult {
  const batchTitleById = new Map(input.batches.map((b) => [b.id, b.title]));
  const shipmentById = new Map(input.shipments.map((s) => [s.id, s]));
  const items: PriorityItem[] = [];

  // 1. Sai lệch hãng báo giao nhưng kho nhận 0
  const discrepancies = detectCarrierDeliveredWarehouseZeroDiscrepancies({
    shipments: input.shipments.map((s) => ({
      id: s.id,
      trackingCode: s.tracking_code,
      carrierName: s.carrier_name,
      currentMilestone: s.current_milestone,
      carrierMarkedDelivered: s.carrier_marked_delivered,
      completedAt: s.completed_at,
    })),
    shipmentEvents: input.shipmentEvents.map((e) => ({
      id: e.id,
      shipmentId: e.shipment_id,
      eventDedupKey: e.event_dedup_key,
      eventType: e.event_type,
    })),
    receipts: input.receipts.map((r) => ({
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

  for (const d of discrepancies) {
    const ship = shipmentById.get(d.shipmentId);
    const batchTitle = ship ? batchTitleById.get(ship.batch_id) : undefined;
    items.push({
      id: `disc-${d.shipmentId}`,
      severity: 'danger',
      categoryLabel: 'Lệch nhận kho',
      title: ship?.tracking_code ? `Vận đơn ${ship.tracking_code}` : 'Kiện hàng lệch nhận kho',
      detail: batchTitle
        ? `${batchTitle} · Hãng báo giao nhưng kho chưa xác nhận`
        : 'Hãng báo đã giao nhưng kho ghi nhận 0',
      href: ship ? `/batches/${ship.batch_id}?tab=post` : '/cong-viec',
    });
  }

  // 2. Sự cố đang mở hoặc đang thương lượng
  for (const inc of input.incidents) {
    if (inc.status !== 'open' && inc.status !== 'negotiating') continue;
    const batchTitle = batchTitleById.get(inc.batch_id);
    items.push({
      id: `inc-${inc.id}`,
      severity: 'danger',
      categoryLabel: 'Sự cố đang mở',
      title: inc.title,
      detail: batchTitle ? `${batchTitle} · Cần cập nhật xử lý` : 'Cần đối chiếu và ghi nhận bồi hoàn',
      href: `/batches/${inc.batch_id}?tab=post`,
    });
  }

  // 3. Chứng từ chưa đối chiếu
  for (const doc of input.documents) {
    if (doc.status === 'reconciled') continue;
    const batchTitle = doc.batch_id ? batchTitleById.get(doc.batch_id) : undefined;
    items.push({
      id: `doc-${doc.id}`,
      severity: 'warn',
      categoryLabel: 'Chứng từ chưa rà',
      title: doc.title,
      detail: batchTitle ? `${batchTitle} · Chưa đối chiếu xong` : 'Cần kiểm tra chứng từ trước khi cọc',
      href: doc.batch_id ? `/batches/${doc.batch_id}?tab=prep&sub=dossier` : '/cong-viec',
    });
  }

  // 4. Cam kết chưa xác nhận
  for (const com of input.commitments) {
    if (com.confirmed_by_user) continue;
    const batchTitle = com.batch_id ? batchTitleById.get(com.batch_id) : undefined;
    items.push({
      id: `com-${com.id}`,
      severity: 'warn',
      categoryLabel: 'Cam kết chưa chốt',
      title: com.title,
      detail: batchTitle ? `${batchTitle} · Chưa xác nhận điều khoản` : 'Cần xác nhận lại cam kết với xưởng',
      href: com.batch_id ? `/batches/${com.batch_id}?tab=prep&sub=dossier` : '/cong-viec',
    });
  }

  // 5. Báo giá chờ xác nhận
  for (const q of input.quotes) {
    const prov = q.field_provenance ?? {};
    const hasInferredUnconfirmed = Object.values(prov).some(
      (entry) => entry.certainty === 'inferred' && !entry.confirmed_by_user
    );
    const needsReview = !q.is_reviewed_by_user || (q.ai_ambiguities?.length ?? 0) > 0 || hasInferredUnconfirmed;
    if (!needsReview) continue;

    const batchTitle = q.batch_id ? batchTitleById.get(q.batch_id) : undefined;
    items.push({
      id: `quote-${q.id}`,
      severity: 'warn',
      categoryLabel: 'Chờ xác nhận',
      title: q.supplier_name || 'Báo giá chưa rõ xưởng',
      detail: batchTitle
        ? `${batchTitle} · Có điều khoản cần xác nhận`
        : 'Đang ở hộp chờ · Cần rà lại báo giá',
      href: q.batch_id ? `/batches/${q.batch_id}` : '/cong-viec?tab=inbox',
    });
  }

  // 6. Khoản thanh toán đến hạn trong 7 ngày tới
  const cashSeries = buildCashDue7DaysSeries(input.payments, input.nowIso);
  for (const day of cashSeries.days) {
    for (const payItem of day.items) {
      const batchTitle = batchTitleById.get(payItem.batchId);
      items.push({
        id: `pay-${payItem.id}`,
        severity: 'info',
        categoryLabel: `Hạn ${day.shortLabel}`,
        title: `${payItem.label} · ${formatCompactVND(payItem.amount)}`,
        detail: batchTitle ? `${batchTitle} · Đến hạn ${day.fullDateLabel}` : `Đến hạn ${day.fullDateLabel}`,
        href: `/batches/${payItem.batchId}?tab=post`,
      });
    }
  }

  return {
    items: items.slice(0, 6),
    totalCount: items.length,
  };
}

/**
 * Dòng thời gian hoạt động gần đây tổng hợp từ mốc thời gian thật của các bản ghi đang có.
 */
export function buildRecentActivity(input: {
  batches: ReadonlyArray<Batch>;
  quotes: ReadonlyArray<Quote>;
  payments: ReadonlyArray<PaymentRecord>;
  shipmentEvents: ReadonlyArray<ShipmentEventRecord>;
  receipts: ReadonlyArray<WarehouseReceiptRecord>;
  incidents: ReadonlyArray<IncidentRecord>;
  settlements: ReadonlyArray<SalesSettlementRecord>;
  timeframe: DashboardTimeframe;
  nowIso?: string;
  limit?: number;
}): ActivityItem[] {
  const limit = input.limit ?? 6;
  const batchTitleById = new Map(input.batches.map((b) => [b.id, b.title]));
  const events: ActivityItem[] = [];

  for (const b of input.batches) {
    events.push({
      id: `act-batch-${b.id}`,
      timestamp: b.updated_at || b.created_at,
      dateLabel: formatRelativeDateVi(b.updated_at || b.created_at, input.nowIso),
      kind: 'batch',
      kindLabel: 'Đợt nhập',
      title: b.title,
      detail: `${STATUS_DISPLAY[b.status].label} · ${b.product_name}`,
      href: `/batches/${b.id}`,
    });
  }

  for (const q of input.quotes) {
    const batchTitle = q.batch_id ? batchTitleById.get(q.batch_id) : null;
    events.push({
      id: `act-quote-${q.id}`,
      timestamp: q.created_at,
      dateLabel: formatRelativeDateVi(q.created_at, input.nowIso),
      kind: 'quote',
      kindLabel: 'Báo giá',
      title: `Nhận báo giá từ ${q.supplier_name}`,
      detail: batchTitle ? `Gắn vào ${batchTitle}` : 'Đang nằm trong hộp chờ phân loại',
      href: q.batch_id ? `/batches/${q.batch_id}` : '/cong-viec?tab=inbox',
    });
  }

  for (const p of input.payments) {
    const batchTitle = batchTitleById.get(p.batch_id);
    const ts = p.paid_at || p.updated_at || p.created_at;
    events.push({
      id: `act-pay-${p.id}`,
      timestamp: ts,
      dateLabel: formatRelativeDateVi(ts, input.nowIso),
      kind: 'payment',
      kindLabel: 'Thanh toán',
      title: p.milestone_label || 'Cập nhật thanh toán',
      detail:
        p.status === 'paid'
          ? `Đã thanh toán ${formatCompactVND(Number(p.paid_amount))}${batchTitle ? ` · ${batchTitle}` : ''}`
          : `Phải trả ${formatCompactVND(Number(p.payable_amount))}${batchTitle ? ` · ${batchTitle}` : ''}`,
      href: `/batches/${p.batch_id}?tab=post`,
    });
  }

  for (const ev of input.shipmentEvents) {
    const batchTitle = batchTitleById.get(ev.batch_id);
    const ts = ev.event_time || ev.created_at;
    events.push({
      id: `act-ship-${ev.id}`,
      timestamp: ts,
      dateLabel: formatRelativeDateVi(ts, input.nowIso),
      kind: 'shipment',
      kindLabel: 'Vận chuyển',
      title: ev.raw_notice ? truncateLabel(ev.raw_notice, 48) : 'Cập nhật trạng thái vận đơn',
      detail: batchTitle ?? 'Theo dõi vận chuyển sau chốt',
      href: `/batches/${ev.batch_id}?tab=post`,
    });
  }

  for (const r of input.receipts) {
    const batchTitle = batchTitleById.get(r.batch_id);
    const ts = r.confirmed_at || r.updated_at || r.created_at;
    events.push({
      id: `act-rec-${r.id}`,
      timestamp: ts,
      dateLabel: formatRelativeDateVi(ts, input.nowIso),
      kind: 'receipt',
      kindLabel: 'Kiểm kho',
      title: r.confirmed_by_user
        ? `Đã kiểm nhận ${r.usable_qty ?? r.received_qty ?? 0} sản phẩm dùng được`
        : 'Tạo phiếu chờ kiểm nhận kho',
      detail: batchTitle ?? 'Biên bản kiểm nhận',
      href: `/batches/${r.batch_id}?tab=post`,
    });
  }

  for (const inc of input.incidents) {
    const batchTitle = batchTitleById.get(inc.batch_id);
    const ts = inc.updated_at || inc.created_at;
    events.push({
      id: `act-inc-${inc.id}`,
      timestamp: ts,
      dateLabel: formatRelativeDateVi(ts, input.nowIso),
      kind: 'incident',
      kindLabel: 'Sự cố',
      title: inc.title,
      detail: batchTitle ?? 'Ghi nhận sự cố lô hàng',
      href: `/batches/${inc.batch_id}?tab=post`,
    });
  }

  for (const s of input.settlements) {
    const batchTitle = batchTitleById.get(s.batch_id);
    const ts = s.settled_at || s.updated_at || s.created_at;
    events.push({
      id: `act-set-${s.id}`,
      timestamp: ts,
      dateLabel: formatRelativeDateVi(ts, input.nowIso),
      kind: 'settlement',
      kindLabel: 'Quyết toán',
      title: `Quyết toán đơn ${s.order_ref}`,
      detail:
        s.settlement_amount !== null
          ? `Thực nhận ${formatCompactVND(Number(s.settlement_amount))}${batchTitle ? ` · ${batchTitle}` : ''}`
          : batchTitle ?? 'Cập nhật sao kê quyết toán',
      href: `/batches/${s.batch_id}?tab=settlement`,
    });
  }

  const filtered = filterByTimeframe(events, (e) => e.timestamp, input.timeframe, input.nowIso);
  filtered.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return filtered.slice(0, limit);
}
