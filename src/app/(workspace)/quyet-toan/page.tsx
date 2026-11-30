'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  calculateActualUnitCostAndVariance,
  calculateContributionMargin,
  evaluateIncidentsSummary,
  evaluatePostFinalizeTimelines,
  evaluateSalesSettlements,
  formatVND,
} from '@/lib/economics-engine';
import { formatCompactVND } from '@/lib/dashboard-view-model';
import type {
  Batch,
  IncidentRecord,
  PaymentRecord,
  PlanVersion,
  SalesSettlementRecord,
  WarehouseReceiptRecord,
} from '@/types/database';
import { useDrawer } from '@/components/layout/DrawerContext';
import { formatDbError, isMissingSchemaObjectError, runWithRetry } from '@/components/layout/db-error';

type SettlementFilter = 'all' | 'settled' | 'pending';

export default function QuyetToanPage() {
  const { version } = useDrawer();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [settlements, setSettlements] = useState<SalesSettlementRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [receipts, setReceipts] = useState<WarehouseReceiptRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [planVersions, setPlanVersions] = useState<PlanVersion[]>([]);
  const [filter, setFilter] = useState<SettlementFilter>('all');
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [bRes, setRes, payRes, recRes, incRes, pvRes] = await Promise.all([
      runWithRetry(() =>
        supabase.from('procurement_batches').select('*').order('updated_at', { ascending: false })
      ),
      runWithRetry(() =>
        supabase.from('sales_settlements').select('*').order('created_at', { ascending: false })
      ),
      runWithRetry(() => supabase.from('payments').select('*')),
      runWithRetry(() => supabase.from('receipts').select('*')),
      runWithRetry(() => supabase.from('incidents').select('*')),
      runWithRetry(() =>
        supabase.from('plan_versions').select('*').order('version_number', { ascending: false })
      ),
    ]);
    if (bRes.error) {
      setDbError(formatDbError(bRes.error));
    } else if (setRes.error && !isMissingSchemaObjectError(setRes.error)) {
      setDbError(formatDbError(setRes.error));
    } else {
      setDbError(null);
    }
    setBatches((bRes.data ?? []) as Batch[]);
    setSettlements((setRes.data ?? []) as SalesSettlementRecord[]);
    setPayments((payRes.data ?? []) as PaymentRecord[]);
    setReceipts((recRes.data ?? []) as WarehouseReceiptRecord[]);
    setIncidents((incRes.data ?? []) as IncidentRecord[]);
    setPlanVersions((pvRes.data ?? []) as PlanVersion[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  const rows = useMemo(() => {
    return batches.map((batch) => {
      const bSettlements = settlements.filter((s) => s.batch_id === batch.id);
      const bPayments = payments.filter((p) => p.batch_id === batch.id);
      const bReceipts = receipts.filter((r) => r.batch_id === batch.id);
      const bIncidents = incidents.filter((i) => i.batch_id === batch.id);
      const bPv = planVersions.find((pv) => pv.batch_id === batch.id) ?? null;

      const salesSummary = evaluateSalesSettlements(
        bSettlements.map((s) => ({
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

      const postSummary = evaluatePostFinalizeTimelines({
        payments: bPayments.map((p) => ({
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
        receipts: bReceipts.map((r) => ({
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
        bIncidents.map((inc) => ({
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

      const snapEval = bPv ? (bPv.snapshot_evaluation as Record<string, unknown>) : null;
      const numOrNull = (val: unknown): number | null =>
        typeof val === 'number' && Number.isFinite(val) ? val : null;

      const unitCostRes = calculateActualUnitCostAndVariance({
        confirmedPaidTotal: postSummary.paymentSummary.totalPaid,
        remainingUnpaidTotal: postSummary.paymentSummary.remainingPayable,
        incidentExtraCostTotal: incSummary.totalActualExtraCost,
        verifiedReceivedCompensationTotal: incSummary.totalReceivedCompensation,
        allocatedConsolidatedFreightTotal: 0,
        sellableUnitsFromConfirmedReceipts: postSummary.sellableInventoryAdded,
        budgetedTotalKnown: numOrNull(snapEval?.totalKnownCost),
        budgetedUnitCostMin:
          numOrNull(snapEval?.landedCostPerUnitMin) ?? numOrNull(snapEval?.landedCostPerUnit),
        budgetedUnitCostMax:
          numOrNull(snapEval?.landedCostPerUnitMax) ?? numOrNull(snapEval?.landedCostPerUnit),
      });

      const settledUnits = salesSummary.rows
        .filter((r) => r.canInferProfit)
        .reduce((sum, r) => sum + (r.soldQty ?? 1), 0);

      const marginRes = calculateContributionMargin({
        settlementAmount: salesSummary.settledCount > 0 ? salesSummary.totalSettledAmount : null,
        cogs:
          unitCostRes.actualConfirmedUnitCost !== null && settledUnits > 0
            ? unitCostRes.actualConfirmedUnitCost * settledUnits
            : null,
        externalAdsCost: salesSummary.totalExternalAdsCost,
        packagingCost: salesSummary.totalPackagingCost,
        otherSellingCost: salesSummary.totalOtherSellingCost,
      });

      return {
        batch,
        salesSummary,
        unitCostRes,
        marginRes,
      };
    });
  }, [batches, settlements, payments, receipts, incidents, planVersions]);

  const summary = useMemo(() => {
    const settledRows = rows.filter((r) => r.salesSummary.settledCount > 0);
    const marginRows = rows.filter((r) => r.marginRes.contributionMargin !== null);
    return {
      settledBatchesCount: settledRows.length,
      totalSettledAmount: settledRows.reduce((s, r) => s + r.salesSummary.totalSettledAmount, 0),
      totalMargin:
        marginRows.length > 0
          ? marginRows.reduce((s, r) => s + (r.marginRes.contributionMargin ?? 0), 0)
          : null,
    };
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (filter === 'settled') return rows.filter((r) => r.salesSummary.settledCount > 0);
    if (filter === 'pending') return rows.filter((r) => r.salesSummary.settledCount === 0);
    return rows;
  }, [rows, filter]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="qw-dash-card h-24 animate-pulse bg-[#EEF4FC]" />
        <div className="grid gap-4 md:grid-cols-2">
          <div className="qw-dash-card h-44 animate-pulse bg-[#EEF4FC]" />
          <div className="qw-dash-card h-44 animate-pulse bg-[#EEF4FC]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header data-tour="qt-header" className="qw-dash-card relative overflow-hidden p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#0B47CF] via-[#C9A96E] to-transparent opacity-80"
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-[24px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#0B1321] sm:text-[28px]">
            Quyết toán và lãi thực
          </h1>
          <Link
            href="/cong-viec"
            data-tour="qt-open-batch"
            className="btn-ghost shrink-0 text-xs sm:text-sm"
          >
            <Briefcase size={16} /> Mở đợt nhập
          </Link>
        </div>

        {rows.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF2FA] pt-4">
            <div
              role="tablist"
              data-tour="qt-filter"
              aria-label="Lọc trạng thái quyết toán"
              className="inline-flex rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] p-1"
            >
              {(
                [
                  { id: 'all', label: `Tất cả (${rows.length})` },
                  { id: 'settled', label: `Đã có sao kê (${summary.settledBatchesCount})` },
                  { id: 'pending', label: `Chờ quyết toán (${rows.length - summary.settledBatchesCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[34px] rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                    filter === tab.id
                      ? 'bg-white text-[#0B47CF] shadow-sm'
                      : 'text-[#475569] hover:text-[#0B1321]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {summary.settledBatchesCount > 0 && (
              <div data-tour="qt-totals" className="flex flex-wrap items-center gap-4 text-xs">
                <span className="text-[#475569]">
                  Tổng quyết toán:{' '}
                  <strong className="num text-[#0B1321]" title={formatVND(summary.totalSettledAmount)}>
                    {formatCompactVND(summary.totalSettledAmount)}
                  </strong>
                </span>
                {summary.totalMargin !== null && (
                  <span className="text-[#475569]">
                    Tổng lãi đóng góp:{' '}
                    <strong
                      className={`num ${summary.totalMargin >= 0 ? 'text-[#126B33]' : 'text-[#A4202E]'}`}
                      title={formatVND(summary.totalMargin)}
                    >
                      {summary.totalMargin >= 0 ? '+' : ''}
                      {formatCompactVND(summary.totalMargin)}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </header>

      {dbError && (
        <div
          role="alert"
          className="qw-dash-card flex flex-wrap items-center justify-between gap-3 border-[#F5C2C7] bg-[#FDECEE] p-4 text-xs font-semibold text-[#A4202E]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>{dbError}</span>
          </div>
          <button type="button" onClick={load} className="btn-ghost bg-white px-3 py-1.5 text-xs">
            <RefreshCw size={14} /> Thử tải lại
          </button>
        </div>
      )}

      {rows.length === 0 ? (
        <section
          data-tour="qt-list"
          className="qw-dash-card flex flex-col items-center justify-center px-6 py-12 text-center"
        >
          <svg
            width="64"
            height="52"
            viewBox="0 0 64 52"
            fill="none"
            aria-hidden="true"
            className="mb-4"
          >
            <rect
              x="12"
              y="6"
              width="40"
              height="40"
              rx="8"
              fill="#F8FAFE"
              stroke="#BFD4F5"
              strokeWidth="1.5"
            />
            <path d="M20 18H44M20 26H36M20 34H30" stroke="#0B47CF" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="44" cy="34" r="7" fill="#FBF7EE" stroke="#C9A96E" strokeWidth="1.5" />
            <path d="M41.5 34L43.2 35.7L46.8 32.1" stroke="#856224" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h2 className="text-base font-bold text-[#0B1321]">Chưa có đợt nhập để quyết toán</h2>
        </section>
      ) : visibleRows.length === 0 ? (
        <div className="qw-dash-card py-10 text-center">
          <p className="text-sm font-semibold text-[#0B1321]">Không có đợt nhập trong mục này.</p>
          <button type="button" onClick={() => setFilter('all')} className="btn-ghost mt-3 text-xs">
            Xem tất cả đợt
          </button>
        </div>
      ) : (
        <div data-tour="qt-list" className="grid gap-4 md:grid-cols-2">
          {visibleRows.map(({ batch, salesSummary, unitCostRes, marginRes }) => {
            const hasMargin = marginRes.contributionMargin !== null;
            const isPositive = (marginRes.contributionMargin ?? 0) >= 0;

            return (
              <article
                key={batch.id}
                className="qw-dash-card-interactive flex flex-col justify-between p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-[#0B1321]">{batch.title}</h2>
                    <p className="mt-0.5 text-xs text-[#475569]">
                      {batch.product_name} ·{' '}
                      <span className="num font-semibold text-[#0B1321]">
                        {salesSummary.settledCount}
                      </span>{' '}
                      đã quyết toán ·{' '}
                      <span className="num">{salesSummary.pendingSettlementCount}</span> chờ
                    </p>
                  </div>
                  <span className={salesSummary.settledCount > 0 ? 'badge-ok text-[11px]' : 'badge-warn text-[11px]'}>
                    {salesSummary.settledCount > 0 ? (
                      <>
                        <CheckCircle2 size={12} /> Có sao kê
                      </>
                    ) : (
                      <>
                        <Clock size={12} /> Chờ sao kê
                      </>
                    )}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-[12px] bg-[#F8FAFE] p-3">
                    <div className="text-[11px] font-medium text-[#64748B]">Giá vốn thực / SP</div>
                    <div
                      className="num mt-1 text-sm text-[#0B1321]"
                      title={
                        unitCostRes.actualConfirmedUnitCost !== null
                          ? formatVND(unitCostRes.actualConfirmedUnitCost)
                          : undefined
                      }
                    >
                      {unitCostRes.actualConfirmedUnitCost !== null
                        ? formatCompactVND(unitCostRes.actualConfirmedUnitCost)
                        : 'Chờ kiểm kho'}
                    </div>
                  </div>
                  <div className="rounded-[12px] bg-[#F8FAFE] p-3">
                    <div className="text-[11px] font-medium text-[#64748B]">Tổng quyết toán</div>
                    <div
                      className="num mt-1 text-sm text-[#0B1321]"
                      title={
                        salesSummary.settledCount > 0
                          ? formatVND(salesSummary.totalSettledAmount)
                          : undefined
                      }
                    >
                      {salesSummary.settledCount > 0
                        ? formatCompactVND(salesSummary.totalSettledAmount)
                        : 'Chờ quyết toán'}
                    </div>
                  </div>
                  <div
                    className={`rounded-[12px] p-3 ${
                      hasMargin
                        ? isPositive
                          ? 'bg-[#E6F6EC]'
                          : 'bg-[#FDECEE]'
                        : 'bg-[#FBF7EE]'
                    }`}
                  >
                    <div className="text-[11px] font-medium text-[#475569]">Lãi đóng góp</div>
                    <div
                      className={`num mt-1 text-sm ${
                        hasMargin
                          ? isPositive
                            ? 'text-[#126B33]'
                            : 'text-[#A4202E]'
                          : 'text-[#856224]'
                      }`}
                      title={hasMargin ? formatVND(marginRes.contributionMargin!) : undefined}
                    >
                      {hasMargin
                        ? `${isPositive ? '+' : ''}${formatCompactVND(marginRes.contributionMargin!)}`
                        : marginRes.statusLabel}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex justify-end border-t border-[#E7EEF9] pt-3">
                  <Link
                    href={`/batches/${batch.id}?tab=settlement`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold text-[#0B47CF] transition-colors hover:bg-[#ECF3FE]"
                  >
                    <span>Mở chi tiết quyết toán</span>
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
