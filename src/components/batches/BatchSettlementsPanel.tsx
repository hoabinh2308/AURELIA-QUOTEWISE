'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Coins,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import type { PreparedAttachment } from '@/lib/browser-redactor';
import type { SettlementEffectiveFeeAdvisory } from '@/lib/ai/post-finalize-guards';
import BulkSpreadsheetImportModal from '@/components/imports/BulkSpreadsheetImportModal';
import DocumentRedactor, { type RedactorPageInput } from '@/components/redaction/DocumentRedactor';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import {
  calculateActualUnitCostAndVariance,
  calculateContributionMargin,
  calculateExpectedReturnAdjustedProfit,
  evaluateIncidentsSummary,
  evaluatePostFinalizeTimelines,
  evaluateSalesSettlements,
  evaluateSellingFeeLines,
  formatVND,
} from '@/lib/economics-engine';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type {
  Batch,
  IncidentRecord,
  PaymentRecord,
  PlanVersion,
  SalesSettlementRecord,
  WarehouseReceiptRecord,
} from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import TermHelpTip from '@/components/ui/TermHelpTip';

function parseOptionalNonNeg(raw: string): number | null {
  const num = parseLocaleNumber(raw);
  return num !== null && num >= 0 ? num : null;
}

export default function BatchSettlementsPanel({
  batch,
  settlements,
  payments = [],
  receipts = [],
  incidents = [],
  planVersions = [],
  allocatedFreightTotal = 0,
  onChanged,
}: {
  batch: Batch;
  settlements: SalesSettlementRecord[];
  payments?: PaymentRecord[];
  receipts?: WarehouseReceiptRecord[];
  incidents?: IncidentRecord[];
  planVersions?: PlanVersion[];
  allocatedFreightTotal?: number;
  onChanged: () => void;
}) {
  // Mọi ô tiền và tỷ lệ đều để trống (Luật A), không điền sẵn 0
  const [returnRateInput, setReturnRateInput] = useState('');
  const [returnCostInput, setReturnCostInput] = useState('');
  const [resellableRateInput, setResellableRateInput] = useState('');
  const [manualUnitCogsInput, setManualUnitCogsInput] = useState('');

  const [orderRef, setOrderRef] = useState('');
  const [platformName, setPlatformName] = useState('');
  const [soldQty, setSoldQty] = useState('');
  const [customerPaid, setCustomerPaid] = useState('');
  const [platformSubsidy, setPlatformSubsidy] = useState('');
  const [settlementAmount, setSettlementAmount] = useState('');
  const [commissionSettingPercent, setCommissionSettingPercent] = useState('');
  const [commissionDisplayedPercent, setCommissionDisplayedPercent] = useState('');
  const [commissionActualAmount, setCommissionActualAmount] = useState('');
  const [adsCostAmount, setAdsCostAmount] = useState('');
  const [externalAdsCostAmount, setExternalAdsCostAmount] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [packagingCostAmount, setPackagingCostAmount] = useState('');
  const [otherSellingCostAmount, setOtherSellingCostAmount] = useState('');
  const [sourceRef, setSourceRef] = useState('');

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<'none' | 'add_order' | 'return_calc' | 'ai_image'>('none');
  const [showCommissionFields, setShowCommissionFields] = useState(false);

  // 2.7: AI đọc ảnh quyết toán (đã che PII) & tính phí hiệu dụng gợi ý bộ phí
  const [settlementPages, setSettlementPages] = useState<RedactorPageInput[]>([]);
  const [redactedSettlementImg, setRedactedSettlementImg] = useState<PreparedAttachment | null>(
    null
  );
  const [aiFeeLoading, setAiFeeLoading] = useState(false);
  const [feeAdvisory, setFeeAdvisory] = useState<SettlementEffectiveFeeAdvisory | null>(null);

  function handleSettlementImagePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    setRedactedSettlementImg(null);
    setFeeAdvisory(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSettlementPages([{ pageIndex: 0, dataUrl: reader.result }]);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleExtractEffectiveFees() {
    setErr(null);
    if (!redactedSettlementImg || !redactedSettlementImg.redactedInBrowser) {
      setErr('Che thông tin cá nhân rồi bấm "Xác nhận ảnh đã che" trước khi gửi AI.');
      return;
    }
    setAiFeeLoading(true);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'extract_settlement_effective_fees',
          file: redactedSettlementImg,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error ?? 'AI chưa đọc được ảnh quyết toán — bạn có thể nhập tay bên dưới.');
        return;
      }
      setFeeAdvisory(json.advisory as SettlementEffectiveFeeAdvisory);
    } catch {
      setErr('Mất kết nối AI. Bạn vẫn có thể nhập số liệu quyết toán trực tiếp ở biểu mẫu dưới.');
    } finally {
      setAiFeeLoading(false);
    }
  }

  const feeEvaluation = useMemo(
    () =>
      evaluateSellingFeeLines({
        listedPrice: batch.expected_selling_price,
        lines: batch.selling_fee_lines ?? [],
      }),
    [batch.expected_selling_price, batch.selling_fee_lines]
  );

  const summary = useMemo(
    () =>
      evaluateSalesSettlements(
        settlements.map((s) => ({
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
      ),
    [settlements]
  );

  const postFinalizeSummary = useMemo(
    () =>
      evaluatePostFinalizeTimelines({
        payments: payments.map((p) => ({
          id: p.id,
          milestoneLabel: p.milestone_label,
          payableAmount: p.payable_amount,
          paidAmount: p.paid_amount,
          taxAndFeeScope: p.tax_and_fee_scope,
          taxAndFeeIncludedAmount: p.tax_and_fee_included_amount,
          status: p.status,
        })),
        shipments: [],
        shipmentEvents: [],
        receipts: receipts.map((r) => ({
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
      }),
    [payments, receipts]
  );

  const incidentSummary = useMemo(
    () =>
      evaluateIncidentsSummary(
        incidents.map((inc) => ({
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
      ),
    [incidents]
  );

  const actualCostVariance = useMemo(() => {
    const latestPv = planVersions[0] ?? null;
    const snapEval = latestPv ? (latestPv.snapshot_evaluation as Record<string, unknown>) : null;
    const numOrNull = (val: unknown): number | null =>
      typeof val === 'number' && Number.isFinite(val) ? val : null;

    return calculateActualUnitCostAndVariance({
      confirmedPaidTotal: postFinalizeSummary.paymentSummary.totalPaid,
      remainingUnpaidTotal: postFinalizeSummary.paymentSummary.remainingPayable,
      incidentExtraCostTotal: incidentSummary.totalActualExtraCost,
      verifiedReceivedCompensationTotal: incidentSummary.totalReceivedCompensation,
      allocatedConsolidatedFreightTotal: allocatedFreightTotal,
      sellableUnitsFromConfirmedReceipts: postFinalizeSummary.sellableInventoryAdded,
      budgetedTotalKnown: numOrNull(snapEval?.totalKnownCost),
      budgetedUnitCostMin:
        numOrNull(snapEval?.landedCostPerUnitMin) ?? numOrNull(snapEval?.landedCostPerUnit),
      budgetedUnitCostMax:
        numOrNull(snapEval?.landedCostPerUnitMax) ?? numOrNull(snapEval?.landedCostPerUnit),
    });
  }, [postFinalizeSummary, incidentSummary, allocatedFreightTotal, planVersions]);

  const effectiveUnitCostForMargin =
    parseOptionalNonNeg(manualUnitCogsInput) ?? actualCostVariance.actualConfirmedUnitCost;

  const settledUnitsTotal = useMemo(() => {
    let units = 0;
    for (const row of summary.rows) {
      if (row.canInferProfit) {
        units += row.soldQty ?? 1;
      }
    }
    return units;
  }, [summary.rows]);

  const batchContributionMargin = useMemo(
    () =>
      calculateContributionMargin({
        settlementAmount: summary.settledCount > 0 ? summary.totalSettledAmount : null,
        cogs:
          effectiveUnitCostForMargin !== null && settledUnitsTotal > 0
            ? effectiveUnitCostForMargin * settledUnitsTotal
            : null,
        externalAdsCost: summary.totalExternalAdsCost,
        packagingCost: summary.totalPackagingCost,
        otherSellingCost: summary.totalOtherSellingCost,
      }),
    [summary, effectiveUnitCostForMargin, settledUnitsTotal]
  );

  const perUnitContributionMargin = useMemo(() => {
    if (batchContributionMargin.contributionMargin === null || settledUnitsTotal <= 0) {
      return null;
    }
    return batchContributionMargin.contributionMargin / settledUnitsTotal;
  }, [batchContributionMargin.contributionMargin, settledUnitsTotal]);

  const expectedReturnProfit = useMemo(
    () =>
      calculateExpectedReturnAdjustedProfit({
        contributionMargin: perUnitContributionMargin,
        returnRatePercent: parseOptionalNonNeg(returnRateInput),
        returnCostPerOrder: parseOptionalNonNeg(returnCostInput),
        resellableRatePercent: parseOptionalNonNeg(resellableRateInput),
        unitCost: effectiveUnitCostForMargin,
      }),
    [
      perUnitContributionMargin,
      returnRateInput,
      returnCostInput,
      resellableRateInput,
      effectiveUnitCostForMargin,
    ]
  );

  async function handleAddSettlement(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInfo(null);

    if (!orderRef.trim()) {
      setErr('Hãy nhập mã đơn hàng để theo dõi quyết toán.');
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    const parsedSettlement = parseOptionalNonNeg(settlementAmount);
    const parsedRefund = parseOptionalNonNeg(refundAmount);
    const parsedQty = parseOptionalNonNeg(soldQty);

    const status: SalesSettlementRecord['settlement_status'] =
      parsedRefund !== null && parsedRefund > 0 && parsedSettlement === null
        ? 'refunded'
        : parsedSettlement !== null
          ? 'settled'
          : 'pending_settlement';

    const { error } = await runWithRetry(() =>
      supabase.from('sales_settlements').insert({
        user_id: user.id,
        batch_id: batch.id,
        order_ref: sanitizeTextForStorage(orderRef.trim()) ?? orderRef.trim(),
        platform_name: platformName.trim() ? sanitizeTextForStorage(platformName.trim()) : null,
        sold_qty: parsedQty !== null && parsedQty > 0 ? Math.round(parsedQty) : null,
        customer_paid_amount: parseOptionalNonNeg(customerPaid),
        platform_subsidy_amount: parseOptionalNonNeg(platformSubsidy),
        settlement_amount: parsedSettlement,
        commission_setting_percent: parseOptionalNonNeg(commissionSettingPercent),
        commission_displayed_percent: parseOptionalNonNeg(commissionDisplayedPercent),
        commission_actual_amount: parseOptionalNonNeg(commissionActualAmount),
        ads_cost_amount: parseOptionalNonNeg(adsCostAmount),
        external_ads_cost_amount: parseOptionalNonNeg(externalAdsCostAmount),
        refund_amount: parsedRefund,
        packaging_cost_amount: parseOptionalNonNeg(packagingCostAmount),
        other_selling_cost_amount: parseOptionalNonNeg(otherSellingCostAmount),
        settlement_status: status,
        settled_at: status === 'settled' ? new Date().toISOString() : null,
        source_ref: sourceRef.trim() ? sanitizeTextForStorage(sourceRef.trim()) : null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setOrderRef('');
    setPlatformName('');
    setSoldQty('');
    setCustomerPaid('');
    setPlatformSubsidy('');
    setSettlementAmount('');
    setCommissionSettingPercent('');
    setCommissionDisplayedPercent('');
    setCommissionActualAmount('');
    setAdsCostAmount('');
    setExternalAdsCostAmount('');
    setRefundAmount('');
    setPackagingCostAmount('');
    setOtherSellingCostAmount('');
    setSourceRef('');
    setActiveTool('none');
    setShowCommissionFields(false);
    setInfo(
      parsedSettlement === null
        ? 'Đã ghi nhận đơn ở trạng thái "Chờ quyết toán".'
        : 'Đã ghi nhận đơn sao kê.'
    );
    onChanged();
  }

  async function handleDeleteSettlement(rowId: string) {
    setErr(null);
    const supabase = createClient();
    const { error } = await runWithRetry(() =>
      supabase.from('sales_settlements').delete().eq('id', rowId)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  return (
    <div className="space-y-5">
      {/* 1 Crisp Top KPI Strip — 4 Clear Numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="qw-dash-card p-4">
          <div className="flex items-center text-[11px] font-semibold text-[#64748B]">
            <span>Đã chi thực tế</span>
            <TermHelpTip
              term="Đã chi thực tế"
              meaning="Tổng tiền đã thanh toán (trừ bồi thường đã nhận có chứng cứ). Chưa gồm phần ước tính còn phải trả."
            />
          </div>
          <div className="num mt-1 text-base font-extrabold text-[#0B1321]">
            {actualCostVariance.confirmedActualTotalCost > 0
              ? formatVND(actualCostVariance.confirmedActualTotalCost)
              : 'Chưa có'}
          </div>
        </div>

        <div className="qw-dash-card p-4">
          <div className="flex items-center text-[11px] font-semibold text-[#64748B]">
            <span>Giá vốn thực / SP</span>
            <TermHelpTip
              term="Giá vốn thực / SP"
              formula="Tổng chi đã xác nhận ÷ Số SP kiểm kho dùng được"
              meaning="Chỉ tính trên số lượng hàng dùng được đã xác nhận trong kho (đã trừ hàng thiếu và lỗi)."
            />
          </div>
          <div className="num mt-1 text-base font-extrabold text-[#0B47CF]">
            {actualCostVariance.actualConfirmedUnitCost !== null
              ? formatVND(actualCostVariance.actualConfirmedUnitCost)
              : 'Chưa có'}
          </div>
          {actualCostVariance.unitCostVarianceFromMaxBudget !== null && (
            <div className="mt-0.5 text-[11px] font-semibold text-[#8A5A00]">
              Lệch dự toán: {actualCostVariance.unitCostVarianceFromMaxBudget > 0 ? '+' : ''}
              {formatVND(actualCostVariance.unitCostVarianceFromMaxBudget)}
            </div>
          )}
        </div>

        <div className="qw-dash-card p-4">
          <div className="text-[11px] font-semibold text-[#64748B]">Tổng quyết toán</div>
          <div className="num mt-1 text-base font-extrabold text-[#0B1321]">
            {summary.settledCount > 0 ? formatVND(summary.totalSettledAmount) : 'Chờ quyết toán'}
          </div>
          {summary.totalCustomerPaid > 0 && (
            <div className="mt-0.5 text-[11px] text-[#64748B]">
              Khách trả: <b className="num">{formatVND(summary.totalCustomerPaid)}</b>
            </div>
          )}
        </div>

        <div className="qw-dash-card border-[#86EFAC] bg-[#E6F6EC]/50 p-4">
          <div className="flex items-center text-[11px] font-semibold text-[#126B33]">
            <span>Lãi đóng góp</span>
            <TermHelpTip
              term="Lãi đóng góp thực tế"
              meaning="Chỉ tính trên các đơn đã có tiền quyết toán và có giá vốn thực từ kiểm kho."
            />
          </div>
          <div className="num mt-1 text-base font-extrabold text-[#126B33]">
            {batchContributionMargin.contributionMargin !== null
              ? formatVND(batchContributionMargin.contributionMargin)
              : batchContributionMargin.statusLabel}
          </div>
        </div>
      </div>

      {/* Main Settlements Card with Clean Progressive Action Toolbar */}
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7EEF9] pb-3.5">
          <div className="flex items-center gap-2">
            <Receipt size={18} className="text-[#0B47CF]" />
            <h2 className="text-base font-bold text-[#0B1321]">
              Đơn hàng &amp; sao kê ({settlements.length})
            </h2>
            {summary.pendingSettlementCount > 0 && (
              <span className="badge bg-[#FFF4DB] text-[#8A5A00]">
                {summary.pendingSettlementCount} chờ
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTool((v) => (v === 'add_order' ? 'none' : 'add_order'))}
              className={activeTool === 'add_order' ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
            >
              {activeTool === 'add_order' ? 'Đóng' : (<><Plus size={14} /> Thêm đơn sao kê</>)}
            </button>
            <BulkSpreadsheetImportModal
              mode="sales_settlements"
              batchId={batch.id}
              existingOrderRefs={settlements.map((s) => s.order_ref)}
              onImported={onChanged}
            />
            <button
              type="button"
              onClick={() => setActiveTool((v) => (v === 'return_calc' ? 'none' : 'return_calc'))}
              className={`btn-ghost min-h-[34px] px-3 py-1.5 text-xs ${activeTool === 'return_calc' ? 'border-[#0B47CF] bg-[#ECF3FE] text-[#0B47CF]' : ''}`}
            >
              <Coins size={13} /> Tính lãi sau hoàn
            </button>
            <button
              type="button"
              onClick={() => setActiveTool((v) => (v === 'ai_image' ? 'none' : 'ai_image'))}
              className={`btn-ghost min-h-[34px] px-3 py-1.5 text-xs ${activeTool === 'ai_image' ? 'border-[#0B47CF] bg-[#ECF3FE] text-[#0B47CF]' : ''}`}
            >
              <Camera size={13} /> Đọc ảnh sao kê (AI)
            </button>
          </div>
        </div>

        {err && (
          <div className="flex items-start gap-2 rounded-[12px] border border-[#F5C2C7] bg-[#FDECEE] p-3 text-xs font-semibold text-[#A4202E]">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>{err}</span>
          </div>
        )}
        {info && (
          <div className="flex items-start gap-2 rounded-[12px] border border-[#1E8E3E]/40 bg-[#E8F5EC] p-3 text-xs font-semibold text-[#1E8E3E]">
            <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
            <span>{info}</span>
          </div>
        )}

        {/* Tool 1: Progressive Add Settlement Form */}
        {activeTool === 'add_order' && (
          <form
            onSubmit={handleAddSettlement}
            className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Mã đơn hàng *</label>
                <input
                  className="input bg-white text-xs sm:text-sm"
                  value={orderRef}
                  onChange={(e) => setOrderRef(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Kênh bán</label>
                <input
                  className="input bg-white text-xs sm:text-sm"
                  value={platformName}
                  onChange={(e) => setPlatformName(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Khách trả (VNĐ)</label>
                <MoneyInput
                  className="input num bg-white text-xs sm:text-sm"
                  value={customerPaid}
                  onValueChange={(val) => setCustomerPaid(val)}
                />
              </div>
              <div>
                <label className="label flex items-center">
                  <span>Tiền quyết toán (VNĐ)</span>
                  <TermHelpTip
                    term="Tiền quyết toán"
                    meaning="Tiền sàn thực trả về ví sau khi trừ phí. Nếu để trống, đơn ở trạng thái Chờ quyết toán và chưa tính lãi."
                  />
                </label>
                <MoneyInput
                  className="input num bg-white text-xs sm:text-sm"
                  value={settlementAmount}
                  onValueChange={(val) => setSettlementAmount(val)}
                />
              </div>
              <div>
                <label className="label">Số lượng bán</label>
                <input
                  className="input num bg-white text-xs sm:text-sm"
                  type="number"
                  min="1"
                  step="1"
                  value={soldQty}
                  onChange={(e) => setSoldQty(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Hoàn / giảm trừ (VNĐ)</label>
                <MoneyInput
                  className="input num bg-white text-xs sm:text-sm"
                  value={refundAmount}
                  onValueChange={(val) => setRefundAmount(val)}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowCommissionFields((v) => !v)}
              className="text-xs font-semibold text-[#0B47CF] hover:underline"
            >
              {showCommissionFields
                ? 'Ẩn chi tiết hoa hồng & chi phí bán'
                : '+ Chi tiết hoa hồng, quảng cáo & đóng gói'}
            </button>

            {showCommissionFields && (
              <div className="grid grid-cols-1 gap-4 border-t border-[#E7EEF9] pt-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="label">Hoa hồng mức cài (%)</label>
                  <input
                    className="input num bg-white text-xs"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={commissionSettingPercent}
                    onChange={(e) => setCommissionSettingPercent(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Hoa hồng hiển thị (%)</label>
                  <input
                    className="input num bg-white text-xs"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={commissionDisplayedPercent}
                    onChange={(e) => setCommissionDisplayedPercent(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Hoa hồng thực trừ (VNĐ)</label>
                  <MoneyInput
                    className="input num bg-white text-xs"
                    value={commissionActualAmount}
                    onValueChange={(val) => setCommissionActualAmount(val)}
                  />
                </div>
                <div>
                  <label className="label">Nền tảng tài trợ (VNĐ)</label>
                  <MoneyInput
                    className="input num bg-white text-xs"
                    value={platformSubsidy}
                    onValueChange={(val) => setPlatformSubsidy(val)}
                  />
                </div>
                <div>
                  <label className="label">Quảng cáo trong sàn (VNĐ)</label>
                  <MoneyInput
                    className="input num bg-white text-xs"
                    value={adsCostAmount}
                    onValueChange={(val) => setAdsCostAmount(val)}
                  />
                </div>
                <div>
                  <label className="label">Quảng cáo ngoài sàn (VNĐ)</label>
                  <MoneyInput
                    className="input num bg-white text-xs"
                    value={externalAdsCostAmount}
                    onValueChange={(val) => setExternalAdsCostAmount(val)}
                  />
                </div>
                <div>
                  <label className="label">Bao bì đóng gói (VNĐ)</label>
                  <MoneyInput
                    className="input num bg-white text-xs"
                    value={packagingCostAmount}
                    onValueChange={(val) => setPackagingCostAmount(val)}
                  />
                </div>
                <div>
                  <label className="label">Chi phí bán khác (VNĐ)</label>
                  <MoneyInput
                    className="input num bg-white text-xs"
                    value={otherSellingCostAmount}
                    onValueChange={(val) => setOtherSellingCostAmount(val)}
                  />
                </div>
                <div>
                  <label className="label">Nguồn chứng từ</label>
                  <input
                    className="input bg-white text-xs"
                    value={sourceRef}
                    onChange={(e) => setSourceRef(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="btn-ghost min-h-[36px] bg-white px-3 py-1.5 text-xs"
              >
                Đóng
              </button>
              <button type="submit" disabled={saving} className="btn-primary min-h-[36px] px-4 py-1.5 text-xs">
                <Plus size={14} /> Lưu đơn sao kê
              </button>
            </div>
          </form>
        )}

        {/* Tool 2: Return-rate Adjusted Profit Calculator (on demand) */}
        {activeTool === 'return_calc' && (
          <div className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0B1321]">Tính lãi kỳ vọng 1 đơn sau tỷ lệ hoàn</span>
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="text-xs font-semibold text-[#64748B] hover:text-[#0B1321]"
              >
                Đóng
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label">Giá vốn / SP (nếu chưa kiểm kho)</label>
                <MoneyInput
                  className="input num bg-white text-xs"
                  value={manualUnitCogsInput}
                  onValueChange={(val) => setManualUnitCogsInput(val)}
                />
              </div>
              <div>
                <label className="label">Tỷ lệ hoàn (%)</label>
                <input
                  className="input num bg-white text-xs"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={returnRateInput}
                  onChange={(e) => setReturnRateInput(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Chi phí mỗi đơn hoàn (VNĐ)</label>
                <MoneyInput
                  className="input num bg-white text-xs"
                  value={returnCostInput}
                  onValueChange={(val) => setReturnCostInput(val)}
                />
              </div>
              <div>
                <label className="label">Hàng hoàn bán lại được (%)</label>
                <input
                  className="input num bg-white text-xs"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={resellableRateInput}
                  onChange={(e) => setResellableRateInput(e.target.value)}
                />
              </div>
            </div>
            {expectedReturnProfit.expectedProfit !== null && (
              <div className="rounded-[10px] bg-white px-3.5 py-2.5 text-sm font-bold text-[#0B47CF]">
                Lãi kỳ vọng sau hoàn / đơn:{' '}
                <span className="num">{formatVND(expectedReturnProfit.expectedProfit)}</span>
              </div>
            )}
          </div>
        )}

        {/* Tool 3: AI Settlement Image Effective Fee Reader (on demand) */}
        {activeTool === 'ai_image' && (
          <div className="space-y-3 rounded-[14px] border border-dashed border-[#BFD4F5] bg-[#F8FAFE] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-bold text-[#0B1321]">
                <Camera size={14} className="text-[#0B47CF]" /> Tải ảnh quyết toán sàn để gợi ý tỷ lệ phí
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleSettlementImagePick}
                className="text-[11px] text-[#475569]"
              />
            </div>

            {settlementPages.length > 0 && (
              <DocumentRedactor
                pages={settlementPages}
                onRedactedReady={(pages) => setRedactedSettlementImg(pages[0] ?? null)}
                onClear={() => {
                  setSettlementPages([]);
                  setRedactedSettlementImg(null);
                }}
              />
            )}

            {redactedSettlementImg && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={aiFeeLoading}
                  onClick={handleExtractEffectiveFees}
                  className="btn-primary px-3 py-1.5 text-xs"
                >
                  <Sparkles size={13} />{' '}
                  {aiFeeLoading ? 'Đang phân tích...' : 'Tính phí hiệu dụng gợi ý'}
                </button>
              </div>
            )}

            {feeAdvisory && (
              <div className="space-y-1.5 rounded-[10px] border border-[#0B47CF]/30 bg-white p-3">
                <div className="flex flex-wrap gap-4 text-xs text-[#475569]">
                  <span>
                    Hoa hồng hiệu dụng:{' '}
                    <strong className="num text-[#0B1321]">
                      {feeAdvisory.effectiveCommissionRateOnGrossPercent !== null
                        ? `${feeAdvisory.effectiveCommissionRateOnGrossPercent}%`
                        : 'Chưa đủ số'}
                    </strong>
                  </span>
                  <span>
                    Tổng khấu trừ sàn:{' '}
                    <strong className="num text-[#0B1321]">
                      {feeAdvisory.effectiveTotalDeductionRateOnGrossPercent !== null
                        ? `${feeAdvisory.effectiveTotalDeductionRateOnGrossPercent}%`
                        : 'Chưa đủ số'}
                    </strong>
                  </span>
                </div>
                {feeAdvisory.question && (
                  <div className="text-[11px] text-[#8A5A00]">{feeAdvisory.question}</div>
                )}
              </div>
            )}

            {(batch.selling_fee_lines ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2 border-t border-[#E7EEF9] pt-2.5">
                <span className="badge bg-white text-[#0B47CF]">
                  % giá niêm yết: {feeEvaluation.groupedPercentByBasis.listed_price}%
                </span>
                <span className="badge bg-white text-[#0B47CF]">
                  % khách trả: {feeEvaluation.groupedPercentByBasis.customer_paid}%
                </span>
                <span className="badge bg-white text-[#0B47CF]">
                  % quyết toán: {feeEvaluation.groupedPercentByBasis.settlement_amount}%
                </span>
              </div>
            )}
          </div>
        )}

        {/* Danh sách đơn sao kê */}
        {summary.rows.length === 0 && activeTool === 'none' ? (
          <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
            Chưa có đơn sao kê nào
          </div>
        ) : summary.rows.length > 0 ? (
          <div className="space-y-2">
            {summary.rows.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#DCE6F5] bg-white p-3.5 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#0F172A]">{row.orderRef}</span>
                    <span
                      className={`badge ${
                        row.displayStatus === 'Đã quyết toán'
                          ? 'bg-[#E8F5EC] text-[#1E8E3E]'
                          : row.displayStatus === 'Hoàn hàng'
                            ? 'bg-[#FDECEE] text-[#A4202E]'
                            : 'bg-[#FFF4DB] text-[#8A5A00]'
                      }`}
                    >
                      {row.displayStatus}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-[#475569]">
                    <span>
                      Khách trả:{' '}
                      <strong className="num">
                        {row.customerPaidAmount !== null ? formatVND(row.customerPaidAmount) : 'Chưa ghi'}
                      </strong>
                    </span>
                    <span>
                      Quyết toán:{' '}
                      <strong className="num text-[#1E8E3E]">
                        {row.settlementAmount !== null ? formatVND(row.settlementAmount) : 'Chờ quyết toán'}
                      </strong>
                    </span>
                    {row.commissionActualAmount !== null && (
                      <span>
                        Hoa hồng thực trừ: <strong className="num">{formatVND(row.commissionActualAmount)}</strong>
                      </span>
                    )}
                    {row.adsCostAmount !== null && (
                      <span>
                        QC sàn: <strong className="num">{formatVND(row.adsCostAmount)}</strong>
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteSettlement(row.id)}
                  className="rounded-lg p-1.5 text-[#A4202E] hover:bg-[#FDECEE]"
                  title="Xóa đơn sao kê"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
