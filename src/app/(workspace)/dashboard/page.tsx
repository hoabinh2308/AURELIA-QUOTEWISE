'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  computeDashboardMetrics,
  resolveAwaitingConfirmationHref,
} from '@/lib/dashboard-metrics';
import { STARTER_DATA_BUTTON_LABEL } from '@/lib/starter-seed';
import { useSampleDataOffer } from '@/hooks/useSampleDataOffer';
import {
  buildBatchProgressRows,
  buildBatchStatusDistribution,
  buildCashDue7DaysSeries,
  buildSettledBatchesMarginSeries,
  filterByTimeframe,
  type DashboardTimeframe,
} from '@/lib/dashboard-view-model';
import { animateWorkspaceEnter, useGSAP } from '@/lib/motion';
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
import { useDrawer } from '@/components/layout/DrawerContext';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import DashboardHeader from '@/components/dashboard/DashboardHeader';
import DashboardKpiStrip, {
  type DashboardKpiCardItem,
} from '@/components/dashboard/DashboardKpiStrip';
import DashboardChartsGrid from '@/components/dashboard/DashboardChartsGrid';
import DashboardBatchProgress from '@/components/dashboard/DashboardBatchProgress';
import DashboardSkeleton from '@/components/dashboard/DashboardSkeleton';

interface SectionErrors {
  batches: string | null;
  payments: string | null;
  settlements: string | null;
}

export default function DashboardPage() {
  const { version, shopLabel } = useDrawer();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [shipmentEvents, setShipmentEvents] = useState<ShipmentEventRecord[]>([]);
  const [receipts, setReceipts] = useState<WarehouseReceiptRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [documents, setDocuments] = useState<BatchDocument[]>([]);
  const [commitments, setCommitments] = useState<BatchCommitment[]>([]);
  const [settlements, setSettlements] = useState<SalesSettlementRecord[]>([]);
  const [timeframe, setTimeframe] = useState<DashboardTimeframe>('all');
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [sectionErrors, setSectionErrors] = useState<SectionErrors>({
    batches: null,
    payments: null,
    settlements: null,
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const enteredRef = useRef(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [b, q, pay, ship, shipEv, rec, inc, doc, com, set] = await Promise.all([
      runWithRetry(() =>
        supabase.from('procurement_batches').select('*').order('updated_at', { ascending: false })
      ),
      runWithRetry(() =>
        supabase.from('supplier_quotes').select('*').order('created_at', { ascending: false })
      ),
      runWithRetry(() => supabase.from('payments').select('*')),
      runWithRetry(() => supabase.from('shipments').select('*')),
      runWithRetry(() => supabase.from('shipment_events').select('*')),
      runWithRetry(() => supabase.from('receipts').select('*')),
      runWithRetry(() => supabase.from('incidents').select('*')),
      runWithRetry(() => supabase.from('documents').select('*')),
      runWithRetry(() => supabase.from('commitments').select('*')),
      runWithRetry(() => supabase.from('sales_settlements').select('*')),
    ]);

    if (b.error || q.error) {
      setDbError(formatDbError(b.error ?? q.error));
    } else {
      setDbError(null);
    }

    setSectionErrors({
      batches: b.error ? formatDbError(b.error) : null,
      payments: pay.error ? formatDbError(pay.error) : null,
      settlements: set.error ? formatDbError(set.error) : null,
    });

    setBatches((b.data ?? []) as Batch[]);
    setQuotes((q.data ?? []) as Quote[]);
    setPayments((pay.data ?? []) as PaymentRecord[]);
    setShipments((ship.data ?? []) as ShipmentRecord[]);
    setShipmentEvents((shipEv.data ?? []) as ShipmentEventRecord[]);
    setReceipts((rec.data ?? []) as WarehouseReceiptRecord[]);
    setIncidents((inc.data ?? []) as IncidentRecord[]);
    setDocuments((doc.data ?? []) as BatchDocument[]);
    setCommitments((com.data ?? []) as BatchCommitment[]);
    setSettlements((set.data ?? []) as SalesSettlementRecord[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  useGSAP(
    () => {
      if (loading || enteredRef.current) return;
      enteredRef.current = true;
      const items = containerRef.current?.querySelectorAll('.qw-enter');
      if (items && items.length > 0) {
        animateWorkspaceEnter(items);
      }
    },
    { scope: containerRef, dependencies: [loading] }
  );

  const metrics = useMemo(
    () =>
      computeDashboardMetrics({
        batches,
        quotes,
        payments,
        shipments,
        shipmentEvents,
        receipts,
        incidents,
        documents,
        commitments,
        settlements,
      }),
    [
      batches,
      quotes,
      payments,
      shipments,
      shipmentEvents,
      receipts,
      incidents,
      documents,
      commitments,
      settlements,
    ]
  );

  const filteredBatches = useMemo(
    () => filterByTimeframe(batches, (b) => b.updated_at || b.created_at, timeframe),
    [batches, timeframe]
  );

  const cashSeries = useMemo(() => buildCashDue7DaysSeries(payments), [payments]);

  const statusDistribution = useMemo(
    () => buildBatchStatusDistribution(filteredBatches),
    [filteredBatches]
  );

  const marginSeries = useMemo(
    () =>
      buildSettledBatchesMarginSeries({
        batches: filteredBatches,
        settlements,
        payments,
        receipts,
        incidents,
      }),
    [filteredBatches, settlements, payments, receipts, incidents]
  );

  const batchProgressRows = useMemo(
    () =>
      buildBatchProgressRows({
        batches: filteredBatches,
        quotes,
        payments,
        shipments,
        receipts,
        settlements,
        limit: 6,
      }),
    [filteredBatches, quotes, payments, shipments, receipts, settlements]
  );

  const hasAnyData = batches.length > 0 || quotes.length > 0 || payments.length > 0;
  const sampleOffer = useSampleDataOffer({
    hasAnyBatch: batches.length > 0,
    dataLoading: loading,
  });

  async function handleSeedStarterData() {
    setDbError(null);
    const { error } = await sampleOffer.accept();
    if (error) {
      setDbError(error);
    }
  }

  const awaitingConfirmHref = useMemo(
    () => resolveAwaitingConfirmationHref(batches, quotes),
    [batches, quotes]
  );

  const kpiItems: DashboardKpiCardItem[] = useMemo(() => {
    const latestMargin = metrics.latestSettledBatchMargin;
    const hasMarginValue = latestMargin !== null && latestMargin.contributionMargin !== null;

    return [
      {
        id: 'cash-7d',
        tier: 'primary',
        title: 'Tiền cần chuyển 7 ngày tới',
        href: '/cong-viec',
        iconKey: 'cash',
        numericValue: metrics.cashDueNext7DaysTotal,
        valueFormat: 'currency',
        emptyLabel: 'Chưa có dữ liệu',
        statusTag:
          metrics.cashDueNext7DaysCount > 0 ? `${metrics.cashDueNext7DaysCount} khoản` : null,
        metaText: null,
        tone: metrics.cashDueNext7DaysCount > 0 ? 'brand' : 'neutral',
      },
      {
        id: 'latest-margin',
        tier: 'primary',
        title: 'Lãi đóng góp lô gần nhất',
        href: latestMargin ? `/batches/${latestMargin.batchId}?tab=settlement` : '/quyet-toan',
        iconKey: 'margin',
        numericValue: hasMarginValue ? latestMargin.contributionMargin : null,
        valueFormat: 'currency',
        emptyLabel: latestMargin ? latestMargin.statusLabel : 'Chưa có dữ liệu',
        statusTag: hasMarginValue
          ? (latestMargin.contributionMargin ?? 0) >= 0
            ? 'Lãi thực'
            : 'Lỗ thực'
          : null,
        metaText: latestMargin ? `${latestMargin.batchTitle} (${latestMargin.settledCount} đơn)` : null,
        tone: hasMarginValue
          ? (latestMargin.contributionMargin ?? 0) >= 0
            ? 'ok'
            : 'danger'
          : 'neutral',
      },
      {
        id: 'pending-delivery',
        tier: 'secondary',
        title: 'Lô chờ giao / chờ nhận',
        href: '/cong-viec',
        iconKey: 'shipping',
        numericValue:
          metrics.pendingDeliveryOrReceivingCount > 0
            ? metrics.pendingDeliveryOrReceivingCount
            : null,
        valueFormat: 'count',
        emptyLabel: 'Chưa có',
        statusTag: metrics.pendingDeliveryOrReceivingCount > 0 ? 'Đang giao' : null,
        metaText: null,
        tone: metrics.pendingDeliveryOrReceivingCount > 0 ? 'gold' : 'neutral',
      },
      {
        id: 'reconcile',
        tier: 'secondary',
        title: 'Mục cần đối chiếu',
        href: '/cong-viec',
        iconKey: 'reconcile',
        numericValue:
          metrics.reconciliationNeededCount > 0 ? metrics.reconciliationNeededCount : null,
        valueFormat: 'count',
        emptyLabel: hasAnyData ? 'Không có' : 'Chưa có',
        statusTag:
          metrics.reconciliationNeededCount > 0
            ? 'Cần đối chiếu'
            : hasAnyData
              ? 'Ổn định'
              : null,
        metaText: null,
        tone:
          metrics.reconciliationNeededCount > 0
            ? 'danger'
            : hasAnyData
              ? 'ok'
              : 'neutral',
      },
      {
        id: 'awaiting-confirm',
        tier: 'secondary',
        title: 'Phương án “Chờ xác nhận”',
        href: awaitingConfirmHref,
        iconKey: 'confirm',
        numericValue:
          metrics.awaitingConfirmationQuotesCount > 0
            ? metrics.awaitingConfirmationQuotesCount
            : null,
        valueFormat: 'count',
        emptyLabel: hasAnyData ? 'Không có' : 'Chưa có',
        statusTag:
          metrics.awaitingConfirmationQuotesCount > 0
            ? 'Chờ xác nhận'
            : hasAnyData
              ? 'Đã rà'
              : null,
        metaText: null,
        tone:
          metrics.awaitingConfirmationQuotesCount > 0
            ? 'warn'
            : hasAnyData
              ? 'ok'
              : 'neutral',
      },
    ];
  }, [metrics, hasAnyData, awaitingConfirmHref]);

  if (loading) {
    return <DashboardSkeleton />;
  }

  return (
    <div ref={containerRef} className="space-y-6">
      <div className="qw-enter">
        <DashboardHeader
          shopLabel={shopLabel || 'Chủ shop'}
          timeframe={timeframe}
          onTimeframeChange={setTimeframe}
          hasAnyData={hasAnyData}
        />
      </div>

      {dbError && (
        <div
          role="alert"
          className="qw-dash-card flex flex-wrap items-center justify-between gap-3 border-[#F5C2C7] bg-[#FDECEE] p-4 text-xs font-semibold text-[#A4202E] sm:text-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{dbError}</span>
          </div>
          <button
            type="button"
            className="btn-ghost min-h-[40px] bg-white px-3.5 py-1.5 text-xs"
            onClick={load}
          >
            <RefreshCw size={14} aria-hidden="true" /> Thử tải lại
          </button>
        </div>
      )}

      {sampleOffer.visible && !dbError && (
        <div className="qw-enter qw-dash-card flex flex-wrap items-center justify-between gap-4 border-[#BFD4F5] bg-[#F5F8FE] p-4 sm:p-5">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-[#0B1321] sm:text-[15px]">
              Trải nghiệm so sánh báo giá trong 1 cú bấm
            </h2>
            <p className="text-xs text-[#475569] sm:text-sm">
              Tạo nhanh 1 đợt nhập kèm 3 báo giá đối chiếu giá vốn thực tế, hạn mức chuyển hôm nay và mục chờ xác nhận.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-tour="db-starter-btn"
              disabled={sampleOffer.accepting}
              onClick={handleSeedStarterData}
              className="btn-primary shrink-0"
            >
              {sampleOffer.accepting ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={15} aria-hidden="true" />
              )}
              <span>{STARTER_DATA_BUTTON_LABEL}</span>
            </button>
            <button
              type="button"
              aria-label="Ẩn lời mời khởi tạo trải nghiệm"
              disabled={sampleOffer.accepting}
              onClick={() => void sampleOffer.dismiss()}
              className="btn-ghost min-h-[40px] px-2.5 text-[#64748B] hover:text-[#0B1321]"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <DashboardKpiStrip items={kpiItems} />

      <DashboardChartsGrid
        cashSeries={cashSeries}
        statusDistribution={statusDistribution}
        marginSeries={marginSeries}
        cashError={sectionErrors.payments}
        batchesError={sectionErrors.batches}
        settlementError={sectionErrors.settlements}
        onRetry={load}
      />

      <DashboardBatchProgress
        rows={batchProgressRows}
        totalBatchesCount={batches.length}
        timeframe={timeframe}
        onResetTimeframe={() => setTimeframe('all')}
        error={sectionErrors.batches}
        onRetry={load}
        onSeedStarter={sampleOffer.visible && hasAnyData && batches.length === 0 ? handleSeedStarterData : undefined}
        seedingStarter={sampleOffer.accepting}
      />
    </div>
  );
}
