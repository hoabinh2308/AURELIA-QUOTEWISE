'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  PackageCheck,
  Plus,
  ShieldAlert,
  Sparkles,
  Truck,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import type { PendingNoticeEventProposal } from '@/lib/ai/post-finalize-guards';
import {
  applyShipmentEventIdempotent,
  evaluatePostFinalizeTimelines,
  formatVND,
  prepareConfirmedReceiptAdjustment,
} from '@/lib/economics-engine';
import { sanitizePayeeNameWithoutBankAccount } from '@/lib/privacy-sanitizer';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type {
  PaymentRecord,
  ReceiptAdjustmentRecord,
  ShipmentEventRecord,
  ShipmentMilestone,
  ShipmentRecord,
  WarehouseReceiptRecord,
} from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import TermHelpTip from '@/components/ui/TermHelpTip';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';

const MILESTONE_LABELS: Record<ShipmentMilestone, string> = {
  awaiting_dispatch: 'Chờ xưởng giao',
  in_transit: 'Đang vận chuyển',
  arrived_hub: 'Đã tới kho trung chuyển',
  carrier_delivered: 'Hãng báo đã giao',
  warehouse_received: 'Kho đã kiểm nhận',
  disputed: 'Đang khiếu nại / đối chiếu',
};

export default function BatchPostFinalizeTimelinesPanel({
  batchId,
  payments,
  shipments,
  shipmentEvents,
  receipts,
  receiptAdjustments,
  onChanged,
  onOpenDisputeForShipment,
  hideDiscrepancyBanner = false,
}: {
  batchId: string;
  payments: PaymentRecord[];
  shipments: ShipmentRecord[];
  shipmentEvents: ShipmentEventRecord[];
  receipts: WarehouseReceiptRecord[];
  receiptAdjustments: ReceiptAdjustmentRecord[];
  onChanged: () => void;
  onOpenDisputeForShipment?: (shipment: ShipmentRecord) => void;
  hideDiscrepancyBanner?: boolean;
}) {
  const [activeTimeline, setActiveTimeline] = useState<'payments' | 'shipments' | 'receipts'>('payments');
  const [showAddForm, setShowAddForm] = useState(false);

  // Payment form state (mọi ô tiền để trống, không mặc định 0 giả)
  const [payMilestone, setPayMilestone] = useState('');
  const [payPayee, setPayPayee] = useState('');
  const [payDueDate, setPayDueDate] = useState('');
  const [payPayable, setPayPayable] = useState('');
  const [payPaid, setPayPaid] = useState('');
  const [payScope, setPayScope] = useState<PaymentRecord['tax_and_fee_scope']>('unknown');
  const [payTaxFeeIncluded, setPayTaxFeeIncluded] = useState('');
  const [paySourceRef, setPaySourceRef] = useState('');

  // Shipment form state
  const [trackingCode, setTrackingCode] = useState('');
  const [carrierName, setCarrierName] = useState('');
  const [shipmentMilestone, setShipmentMilestone] = useState<ShipmentMilestone>('awaiting_dispatch');
  const [reportedBy, setReportedBy] = useState('');
  const [handoverProof, setHandoverProof] = useState('');

  // Receipt form state
  const [recShipmentId, setRecShipmentId] = useState('');
  const [recDedupKey, setRecDedupKey] = useState('');
  const [recExpected, setRecExpected] = useState('');
  const [recReceived, setRecReceived] = useState('');
  const [recMissing, setRecMissing] = useState('');
  const [recDamaged, setRecDamaged] = useState('');
  const [recUsable, setRecUsable] = useState('');

  // Adjustment modal inline state
  const [adjustingReceiptId, setAdjustingReceiptId] = useState<string | null>(null);
  const [adjustNewUsable, setAdjustNewUsable] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // 2.7: AI đọc thông báo hãng/kho -> chỉ đề xuất, người dùng duyệt mới ghi (khóa chống trùng)
  const [noticeShipmentId, setNoticeShipmentId] = useState('');
  const [noticeText, setNoticeText] = useState('');
  const [aiNoticeLoading, setAiNoticeLoading] = useState(false);
  const [pendingProposal, setPendingProposal] = useState<PendingNoticeEventProposal | null>(null);

  async function handleAnalyzeNotice() {
    setErr(null);
    setInfoMsg(null);
    if (!noticeShipmentId || !noticeText.trim()) {
      setErr('Chọn kiện hàng và dán nội dung thông báo hãng/kho trước khi gọi AI.');
      return;
    }
    setAiNoticeLoading(true);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'parse_post_finalize_notice',
          shipmentId: noticeShipmentId,
          noticeText,
          existingEvents: shipmentEvents.map((e) => ({
            id: e.id,
            shipmentId: e.shipment_id,
            eventDedupKey: e.event_dedup_key,
            eventType: e.event_type,
          })),
          existingReceipts: receipts.map((r) => ({
            id: r.id,
            shipmentId: r.shipment_id,
            eventDedupKey: r.event_dedup_key,
            expectedQty: r.expected_qty,
            receivedQty: r.received_qty,
            missingQty: r.missing_qty,
            damagedQty: r.damaged_qty,
            usableQty: r.usable_qty,
            confirmedByUser: r.confirmed_by_user,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error ?? 'AI không đọc được thông báo — bạn có thể nhập tay ở biểu mẫu bên dưới.');
        return;
      }
      setPendingProposal(json.proposal as PendingNoticeEventProposal);
    } catch {
      setErr('Mất kết nối tới AI. Nội dung đã dán vẫn được giữ để bạn nhập tay.');
    } finally {
      setAiNoticeLoading(false);
    }
  }

  async function handleApproveProposal() {
    if (!pendingProposal || !pendingProposal.canConfirmWrite) return;
    setSaving(true);
    setErr(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    if (pendingProposal.proposalKind === 'warehouse_receipt') {
      const { error } = await runWithRetry(() =>
        supabase.from('receipts').insert({
          user_id: user.id,
          batch_id: batchId,
          shipment_id: pendingProposal.shipmentId,
          event_dedup_key: pendingProposal.eventDedupKey,
          expected_qty: pendingProposal.expectedQty ?? 0,
          received_qty: pendingProposal.receivedQty,
          missing_qty: pendingProposal.missingQty ?? 0,
          damaged_qty: pendingProposal.damagedQty ?? 0,
          usable_qty: pendingProposal.usableQty,
          confirmed_by_user: true,
          confirmed_at: new Date().toISOString(),
          notes: pendingProposal.sourceRef,
        })
      );
      setSaving(false);
      if (error) {
        setErr(formatDbError(error));
        return;
      }
      setPendingProposal(null);
      setNoticeText('');
      setInfoMsg('Đã duyệt đề xuất từ AI và ghi nhận phiếu kho (đã gắn khóa chống trùng).');
      onChanged();
      return;
    }

    const { error } = await runWithRetry(() =>
      supabase.from('shipment_events').insert({
        user_id: user.id,
        shipment_id: pendingProposal.shipmentId,
        batch_id: batchId,
        event_dedup_key: pendingProposal.eventDedupKey,
        event_type: pendingProposal.eventType,
        reported_by: pendingProposal.reportedBy,
        source_ref: pendingProposal.sourceRef,
        raw_notice: sanitizeTextForStorage(noticeText),
        confirmed_by_user: true,
        applied_to_inventory: false,
      })
    );
    if (error) {
      setSaving(false);
      setErr(formatDbError(error));
      return;
    }
    if (pendingProposal.eventType === 'carrier_delivered') {
      await runWithRetry(() =>
        supabase
          .from('shipments')
          .update({
            current_milestone: 'carrier_delivered',
            carrier_marked_delivered: true,
            carrier_delivered_at: new Date().toISOString(),
          })
          .eq('id', pendingProposal.shipmentId)
      );
    }
    setSaving(false);
    setPendingProposal(null);
    setNoticeText('');
    setInfoMsg('Đã duyệt đề xuất từ AI và ghi sự kiện hành trình kiện.');
    onChanged();
  }

  const summary = evaluatePostFinalizeTimelines({
    payments: payments.map((p) => ({
      id: p.id,
      milestoneLabel: p.milestone_label,
      payeeName: p.payee_name,
      dueDate: p.due_date,
      payableAmount: Number(p.payable_amount),
      paidAmount: Number(p.paid_amount),
      taxAndFeeScope: p.tax_and_fee_scope,
      taxAndFeeIncludedAmount:
        p.tax_and_fee_included_amount !== null ? Number(p.tax_and_fee_included_amount) : null,
      status: p.status,
    })),
    shipments: shipments.map((s) => ({
      id: s.id,
      trackingCode: s.tracking_code,
      carrierName: s.carrier_name,
      currentMilestone: s.current_milestone,
      carrierMarkedDelivered: s.carrier_marked_delivered,
      completedAt: s.completed_at,
    })),
    shipmentEvents: shipmentEvents.map((e) => ({
      id: e.id,
      shipmentId: e.shipment_id,
      eventDedupKey: e.event_dedup_key,
      eventType: e.event_type,
    })),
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
  });

  async function addPayment(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInfoMsg(null);
    const payable = parseLocaleNumber(payPayable) ?? Number.NaN;
    const paid = payPaid.trim() === '' ? 0 : (parseLocaleNumber(payPaid) ?? Number.NaN);
    if (!payMilestone.trim() || !Number.isFinite(payable) || payable < 0 || !Number.isFinite(paid) || paid < 0) {
      setErr('Hãy nhập tên đợt thanh toán và số tiền phải trả hợp lệ.');
      return;
    }

    const payeeGuard = sanitizePayeeNameWithoutBankAccount(payPayee);
    if (payeeGuard.rejectedBankAccount) {
      setErr(payeeGuard.error ?? 'Không lưu số tài khoản ngân hàng.');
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

    const remaining = Math.max(0, payable - paid);
    const status: PaymentRecord['status'] =
      paid === 0 ? 'pending' : remaining === 0 ? 'paid' : 'partial';
    const taxFeeNum = payTaxFeeIncluded.trim() !== '' ? parseLocaleNumber(payTaxFeeIncluded) : null;

    const { error } = await runWithRetry(() =>
      supabase.from('payments').insert({
        user_id: user.id,
        batch_id: batchId,
        milestone_label: payMilestone.trim(),
        payee_name: payeeGuard.payeeName,
        due_date: payDueDate || null,
        payable_amount: payable,
        paid_amount: paid,
        remaining_amount: remaining,
        currency: 'VND',
        tax_and_fee_scope: payScope,
        tax_and_fee_included_amount:
          taxFeeNum !== null && Number.isFinite(taxFeeNum) && taxFeeNum >= 0 ? taxFeeNum : null,
        paid_at: paid > 0 ? new Date().toISOString() : null,
        status,
        source_ref: paySourceRef.trim() ? sanitizeTextForStorage(paySourceRef.trim()) : null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    setPayMilestone('');
    setPayPayee('');
    setPayDueDate('');
    setPayPayable('');
    setPayPaid('');
    setPayTaxFeeIncluded('');
    setPaySourceRef('');
    onChanged();
  }

  async function addShipment(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!trackingCode.trim() && !carrierName.trim()) {
      setErr('Hãy nhập mã vận đơn hoặc tên đơn vị vận chuyển.');
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      return;
    }

    const { error } = await runWithRetry(() =>
      supabase.from('shipments').insert({
        user_id: user.id,
        batch_id: batchId,
        tracking_code: trackingCode.trim() || null,
        carrier_name: carrierName.trim() || null,
        current_milestone: shipmentMilestone,
        reported_by: reportedBy.trim() || null,
        handover_proof_ref: handoverProof.trim()
          ? sanitizeTextForStorage(handoverProof.trim())
          : null,
        carrier_marked_delivered: shipmentMilestone === 'carrier_delivered',
        carrier_delivered_at:
          shipmentMilestone === 'carrier_delivered' ? new Date().toISOString() : null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    setTrackingCode('');
    setCarrierName('');
    setReportedBy('');
    setHandoverProof('');
    onChanged();
  }

  async function markCarrierDelivered(s: ShipmentRecord) {
    setErr(null);
    const dedupKey = `manual_carrier_delivered:${s.id}`;
    const check = applyShipmentEventIdempotent({
      existingEvents: shipmentEvents.map((ev) => ({
        id: ev.id,
        shipmentId: ev.shipment_id,
        eventDedupKey: ev.event_dedup_key,
        eventType: ev.event_type,
      })),
      incomingEvent: {
        shipmentId: s.id,
        eventDedupKey: dedupKey,
        eventType: 'carrier_delivered',
      },
    });
    if (!check.accepted) {
      setInfoMsg(check.reason);
      return;
    }

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    await runWithRetry(() =>
      supabase.from('shipment_events').insert({
        user_id: user.id,
        shipment_id: s.id,
        batch_id: batchId,
        event_dedup_key: dedupKey,
        event_type: 'carrier_delivered',
        reported_by: s.carrier_name ?? 'Hãng vận chuyển',
        event_time: new Date().toISOString(),
        confirmed_by_user: true,
        applied_to_inventory: false,
      })
    );

    await runWithRetry(() =>
      supabase
        .from('shipments')
        .update({
          current_milestone: 'carrier_delivered',
          carrier_marked_delivered: true,
          carrier_delivered_at: new Date().toISOString(),
        })
        .eq('id', s.id)
    );
    onChanged();
  }

  async function addReceipt(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInfoMsg(null);
    const expected = parseLocaleNumber(recExpected) ?? Number.NaN;
    const received = recReceived.trim() === '' ? null : parseLocaleNumber(recReceived);
    const missing = recMissing.trim() === '' ? 0 : (parseLocaleNumber(recMissing) ?? 0);
    const damaged = recDamaged.trim() === '' ? 0 : (parseLocaleNumber(recDamaged) ?? 0);
    const usable = recUsable.trim() === '' ? null : parseLocaleNumber(recUsable);

    if (!Number.isInteger(expected) || expected < 0) {
      setErr('Hãy nhập số dự kiến là số nguyên không âm.');
      return;
    }

    const cleanKey = recDedupKey.trim() || null;
    if (cleanKey && receipts.some((r) => (r.event_dedup_key ?? '').trim() === cleanKey)) {
      setErr(`Thông báo kho "${cleanKey}" đã ghi nhận trước đó — không tăng tồn lần hai.`);
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      return;
    }

    const { error } = await runWithRetry(() =>
      supabase.from('receipts').insert({
        user_id: user.id,
        batch_id: batchId,
        shipment_id: recShipmentId || null,
        event_dedup_key: cleanKey,
        expected_qty: expected,
        received_qty: received,
        missing_qty: missing,
        damaged_qty: damaged,
        usable_qty: usable,
        confirmed_by_user: false,
      })
    );
    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    setRecDedupKey('');
    setRecExpected('');
    setRecReceived('');
    setRecMissing('');
    setRecDamaged('');
    setRecUsable('');
    onChanged();
  }

  async function confirmReceipt(r: WarehouseReceiptRecord) {
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient()
        .from('receipts')
        .update({
          confirmed_by_user: true,
          confirmed_at: new Date().toISOString(),
        })
        .eq('id', r.id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function submitAdjustment(r: WarehouseReceiptRecord) {
    setErr(null);
    const nextQty = parseLocaleNumber(adjustNewUsable) ?? Number.NaN;
    const prep = prepareConfirmedReceiptAdjustment({
      receiptId: r.id,
      previousUsableQty: r.usable_qty ?? 0,
      newUsableQty: nextQty,
      reason: adjustReason,
    });
    if (!prep.ok) {
      setErr(prep.error);
      return;
    }

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const { error: adjErr } = await runWithRetry(() =>
      supabase.from('receipt_adjustments').insert({
        user_id: user.id,
        receipt_id: r.id,
        batch_id: batchId,
        previous_usable_qty: prep.previousUsableQty,
        new_usable_qty: prep.newUsableQty,
        delta_qty: prep.deltaQty,
        reason: prep.reason,
      })
    );
    if (adjErr) {
      setErr(formatDbError(adjErr));
      return;
    }

    await runWithRetry(() =>
      supabase
        .from('receipts')
        .update({ usable_qty: prep.newUsableQty })
        .eq('id', r.id)
    );

    setAdjustingReceiptId(null);
    setAdjustNewUsable('');
    setAdjustReason('');
    setInfoMsg('Đã lưu sự kiện điều chỉnh tồn bán được kèm lý do.');
    onChanged();
  }

  return (
    <div className="space-y-6">
      {/* Banner cảnh báo "Hãng đã giao nhưng kho nhận 0" (ẩn nếu trang cha đã hiển thị banner toàn cục) */}
      {!hideDiscrepancyBanner && summary.carrierDeliveredWarehouseZeroAlerts.length > 0 && (
        <div className="card space-y-2 border-[#A4202E]/40 bg-[#FDECEE] p-4 text-xs text-[#A4202E]">
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert size={16} />
            <span>Cảnh báo: hãng báo đã giao nhưng kho nhận 0</span>
          </div>
          {summary.carrierDeliveredWarehouseZeroAlerts.map((al) => {
            const shipObj = shipments.find((item) => item.id === al.shipmentId);
            return (
              <div
                key={al.shipmentId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-white/80 px-3 py-2"
              >
                <span className="font-semibold">{al.message}</span>
                {shipObj && onOpenDisputeForShipment && (
                  <button
                    type="button"
                    onClick={() => onOpenDisputeForShipment(shipObj)}
                    className="rounded-lg bg-[#A4202E] px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Mở đối chiếu ({al.trackingCode ?? 'kiện'})
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 3 Clickable Summary Cards — Select 1 Timeline at a Time */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setActiveTimeline('payments');
            setShowAddForm(false);
          }}
          className={`card space-y-1 p-4 text-left text-xs transition-all ${
            activeTimeline === 'payments'
              ? 'border-2 border-[#0B47CF] bg-[#ECF3FE]/40'
              : 'hover:border-[#6BA3F5]'
          }`}
        >
          <div className="flex items-center justify-between font-bold text-[#475569]">
            <span>1. Thanh toán ({payments.length})</span>
            <Banknote size={15} className="text-[#0B47CF]" />
          </div>
          <div className="num text-base font-extrabold text-[#0B1321]">
            {payments.length === 0 ? 'Chưa có' : formatVND(summary.paymentSummary.totalPaid)}
          </div>
          {payments.length > 0 && (
            <div className="text-[#64748B]">
              Còn lại: <b className="num text-[#0B1321]">{formatVND(summary.paymentSummary.remainingPayable)}</b>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTimeline('shipments');
            setShowAddForm(false);
          }}
          className={`card space-y-1 p-4 text-left text-xs transition-all ${
            activeTimeline === 'shipments'
              ? 'border-2 border-[#0B47CF] bg-[#ECF3FE]/40'
              : 'hover:border-[#6BA3F5]'
          }`}
        >
          <div className="flex items-center justify-between font-bold text-[#475569]">
            <span>2. Vận chuyển ({shipments.length})</span>
            <Truck size={15} className="text-[#0B47CF]" />
          </div>
          <div className="text-base font-extrabold text-[#0B1321]">
            {shipments.length === 0
              ? 'Chưa có'
              : summary.isDelivered
                ? 'Đã hoàn tất giao nhận'
                : `${shipments.length} vận đơn`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTimeline('receipts');
            setShowAddForm(false);
          }}
          className={`card space-y-1 p-4 text-left text-xs transition-all ${
            activeTimeline === 'receipts'
              ? 'border-2 border-[#0B47CF] bg-[#ECF3FE]/40'
              : 'hover:border-[#6BA3F5]'
          }`}
        >
          <div className="flex items-center justify-between font-bold text-[#475569]">
            <span>3. Kiểm kho ({receipts.length})</span>
            <PackageCheck size={15} className="text-[#15803D]" />
          </div>
          <div className="num text-base font-extrabold text-[#15803D]">
            {summary.sellableInventoryAdded !== null
              ? `${summary.sellableInventoryAdded} SP dùng được`
              : 'Chưa kiểm kho'}
          </div>
        </button>
      </div>

      {/* Dòng 1: Thanh toán */}
      {activeTimeline === 'payments' && (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3">
            <div className="flex items-center gap-2">
              <Banknote size={17} className="text-[#0B47CF]" />
              <h3 className="flex items-center text-sm font-bold text-[#0B1321]">
                <span>Thanh toán thực tế</span>
                <TermHelpTip
                  term="Thanh toán thực tế"
                  meaning="Ghi nhận từng đợt cọc và tất toán (không lưu số tài khoản). Trả đủ tiền không tự đánh dấu hàng đã giao."
                />
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className={showAddForm ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
            >
              {showAddForm ? 'Đóng' : (<><Plus size={14} /> Ghi thanh toán</>)}
            </button>
          </div>

          {payments.length === 0 && !showAddForm && (
            <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
              Chưa có đợt thanh toán nào
            </div>
          )}

          {payments.length > 0 && (
            <div className="space-y-2 text-xs">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#DCE6F5] bg-[#F5F8FE] px-3.5 py-2.5"
                >
                  <div>
                    <b>{p.milestone_label}</b> · Bên nhận: {p.payee_name ?? 'Chưa ghi'}
                    {p.tax_and_fee_included_amount !== null && (
                      <span className="num"> · Thuế/phí: {formatVND(p.tax_and_fee_included_amount)}</span>
                    )}
                    {p.due_date && <span> · Hạn: {p.due_date}</span>}
                  </div>
                  <div className="num font-bold text-[#0B1321]">
                    Đã trả {formatVND(p.paid_amount)} / {formatVND(p.payable_amount)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {showAddForm && (
            <form
              onSubmit={async (e) => {
                await addPayment(e);
                setShowAddForm(false);
              }}
              className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label">Mốc thanh toán *</label>
                  <input
                    className="input bg-white text-xs sm:text-sm"
                    value={payMilestone}
                    onChange={(e) => setPayMilestone(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Tên bên nhận (không ghi STK)</label>
                  <input
                    className="input bg-white text-xs sm:text-sm"
                    value={payPayee}
                    onChange={(e) => setPayPayee(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Số phải trả (VNĐ) *</label>
                  <MoneyInput
                    className="input num bg-white text-xs sm:text-sm"
                    value={payPayable}
                    onValueChange={(val) => setPayPayable(val)}
                  />
                </div>
                <div>
                  <label className="label">Số đã trả (VNĐ)</label>
                  <MoneyInput
                    className="input num bg-white text-xs sm:text-sm"
                    value={payPaid}
                    onValueChange={(val) => setPayPaid(val)}
                  />
                </div>
                <div>
                  <label className="label">Hạn thanh toán</label>
                  <input
                    className="input bg-white text-xs sm:text-sm"
                    type="date"
                    aria-label="Hạn thanh toán"
                    value={payDueDate}
                    onChange={(e) => setPayDueDate(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Phạm vi thuế &amp; phí</label>
                  <select
                    className="input bg-white text-xs sm:text-sm"
                    value={payScope}
                    onChange={(e) => setPayScope(e.target.value as PaymentRecord['tax_and_fee_scope'])}
                  >
                    <option value="unknown">Chưa rõ</option>
                    <option value="included">Đã gộp trong khoản này</option>
                    <option value="excluded">Tách riêng</option>
                    <option value="partial">Gộp một phần</option>
                  </select>
                </div>
                <div>
                  <label className="label">
                    Thuế &amp; phí gộp (VNĐ) <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
                  </label>
                  <MoneyInput
                    className="input num bg-white text-xs sm:text-sm"
                    value={payTaxFeeIncluded}
                    onValueChange={(val) => setPayTaxFeeIncluded(val)}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="btn-primary min-h-[36px] px-4 py-1.5 text-xs">
                  <Plus size={14} /> Lưu thanh toán
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Dòng 2: Hành trình kiện */}
      {activeTimeline === 'shipments' && (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3">
            <div className="flex items-center gap-2">
              <Truck size={17} className="text-[#0B47CF]" />
              <h3 className="text-sm font-bold text-[#0B1321]">Vận đơn &amp; hành trình giao hàng</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className={showAddForm ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
            >
              {showAddForm ? 'Đóng' : (<><Plus size={14} /> Thêm vận đơn</>)}
            </button>
          </div>

          {shipments.length === 0 && !showAddForm && (
            <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
              Chưa có vận đơn nào
            </div>
          )}

          {shipments.length > 0 && (
            <div className="space-y-2 text-xs">
              {shipments.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#DCE6F5] bg-[#F5F8FE] px-3.5 py-2.5"
                >
                  <div>
                    <b>{s.tracking_code ?? 'Chưa cấp mã'}</b> · {s.carrier_name ?? 'Chưa rõ hãng'} ·{' '}
                    <b>{MILESTONE_LABELS[s.current_milestone]}</b>
                    {s.reported_by && <span> · Bên báo: {s.reported_by}</span>}
                  </div>
                  {!s.carrier_marked_delivered && (
                    <button
                      type="button"
                      onClick={() => markCarrierDelivered(s)}
                      className="rounded-lg bg-white px-2.5 py-1 font-semibold text-[#0B47CF] hover:bg-[#ECF3FE]"
                    >
                      Đánh dấu hãng báo đã giao
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {showAddForm && (
            <form
              onSubmit={async (e) => {
                await addShipment(e);
                setShowAddForm(false);
              }}
              className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label">Mã vận đơn</label>
                  <input
                    className="input bg-white text-xs sm:text-sm"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Hãng vận chuyển</label>
                  <input
                    className="input bg-white text-xs sm:text-sm"
                    value={carrierName}
                    onChange={(e) => setCarrierName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Trạng thái hiện tại</label>
                  <select
                    className="input bg-white text-xs sm:text-sm"
                    value={shipmentMilestone}
                    onChange={(e) => setShipmentMilestone(e.target.value as ShipmentMilestone)}
                  >
                    {Object.entries(MILESTONE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Bằng chứng giao hàng</label>
                  <input
                    className="input bg-white text-xs sm:text-sm"
                    value={handoverProof}
                    onChange={(e) => setHandoverProof(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="btn-primary min-h-[36px] px-4 py-1.5 text-xs">
                  <Plus size={14} /> Lưu vận đơn
                </button>
              </div>
            </form>
          )}

          {/* 2.7: AI đọc thông báo hãng/kho */}
          {shipments.length > 0 && (
            <div className="space-y-3 rounded-[12px] border border-[#DCE6F5] bg-[#F8FAFE] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                  <Sparkles size={14} className="text-[#0B47CF]" /> Dán thông báo từ hãng / kho (AI)
                </span>
                <select
                  className="input max-w-[240px] bg-white text-xs"
                  value={noticeShipmentId}
                  onChange={(e) => setNoticeShipmentId(e.target.value)}
                >
                  <option value="">Chọn vận đơn...</option>
                  {shipments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.tracking_code ?? `Kiện ${s.id.slice(0, 8)}`}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                className="input min-h-[68px] bg-white text-xs"
                placeholder="Dán tin nhắn báo giao hàng từ hãng hoặc báo nhận kho..."
                value={noticeText}
                onChange={(e) => setNoticeText(e.target.value)}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={aiNoticeLoading}
                  onClick={handleAnalyzeNotice}
                  className="btn-ghost bg-white px-3 py-1.5 text-xs text-[#0B47CF]"
                >
                  <Sparkles size={13} /> {aiNoticeLoading ? 'Đang phân tích...' : 'Phân tích thông báo'}
                </button>
              </div>

              {pendingProposal && (
                <div className="space-y-2 rounded-[10px] border border-[#0B47CF]/30 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#0F172A]">
                      Đề xuất:{' '}
                      {pendingProposal.proposalKind === 'warehouse_receipt'
                        ? 'Ghi phiếu kho nhận hàng'
                        : `Sự kiện hành trình (${pendingProposal.eventType})`}
                    </span>
                    <span className="badge bg-[#ECF3FE] text-[#0B47CF]">
                      Mã chống trùng: {pendingProposal.eventDedupKey}
                    </span>
                  </div>
                  {pendingProposal.duplicateBlocked ? (
                    <div className="rounded-lg bg-[#FDECEE] px-2.5 py-1.5 font-semibold text-[#A4202E]">
                      {pendingProposal.duplicateReason}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#475569]">
                        Dùng được: <strong>{pendingProposal.usableQty ?? 'Chưa nêu'}</strong> · Thiếu:{' '}
                        <strong>{pendingProposal.missingQty ?? 'Chưa nêu'}</strong>
                        {pendingProposal.question ? ` — Hỏi lại: ${pendingProposal.question}` : ''}
                      </span>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleApproveProposal}
                        className="btn-primary px-3 py-1.5 text-xs"
                      >
                        Duyệt và lưu
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Dòng 3: Kho nhận & Dùng được */}
      {activeTimeline === 'receipts' && (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3">
            <div className="flex items-center gap-2">
              <PackageCheck size={17} className="text-[#15803D]" />
              <h3 className="flex items-center text-sm font-bold text-[#0B1321]">
                <span>Phiếu kiểm kho &amp; tồn bán được</span>
                <TermHelpTip
                  term="Tồn bán được"
                  meaning="Chỉ số lượng hàng kiểm kho dùng được đã xác nhận mới được đưa vào tính giá vốn thực tế."
                />
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className={showAddForm ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
            >
              {showAddForm ? 'Đóng' : (<><Plus size={14} /> Tạo phiếu kiểm kho</>)}
            </button>
          </div>

          {receipts.length === 0 && !showAddForm && (
            <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
              Chưa có phiếu kiểm kho nào
            </div>
          )}

          {receipts.length > 0 && (
            <div className="space-y-2 text-xs">
              {receipts.map((r) => {
                const adjList = receiptAdjustments.filter((a) => a.receipt_id === r.id);
                return (
                  <div key={r.id} className="space-y-2 rounded-[10px] border border-[#DCE6F5] bg-[#F5F8FE] px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        Dự kiến: <b className="num">{r.expected_qty}</b> · Nhận:{' '}
                        <b className="num">{r.received_qty ?? 'Chưa đếm'}</b> · Thiếu:{' '}
                        <b className="num">{r.missing_qty}</b> · Lỗi: <b className="num">{r.damaged_qty}</b> ·{' '}
                        Dùng được: <b className="num text-[#15803D]">{r.usable_qty ?? 'Chưa chốt'}</b>{' '}
                        {r.confirmed_by_user ? (
                          <span className="rounded-full bg-[#E6F6EC] px-2 py-0.5 text-[10px] font-bold text-[#15803D]">
                            Đã xác nhận
                          </span>
                        ) : (
                          <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#9A3412]">
                            Chờ xác nhận
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {!r.confirmed_by_user ? (
                          <button
                            type="button"
                            onClick={() => confirmReceipt(r)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#15803D] px-2.5 py-1 font-bold text-white"
                          >
                            <CheckCircle2 size={13} /> Xác nhận vào tồn bán
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustingReceiptId(r.id);
                              setAdjustNewUsable(String(r.usable_qty ?? 0));
                            }}
                            className="rounded-lg bg-white px-2.5 py-1 font-semibold text-[#0B47CF]"
                          >
                            Điều chỉnh số
                          </button>
                        )}
                      </div>
                    </div>
                    {adjustingReceiptId === r.id && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[#DCE6F5] pt-2">
                        <input
                          className="input num w-28 bg-white"
                          type="number"
                          min={0}
                          placeholder="Số mới"
                          value={adjustNewUsable}
                          onChange={(e) => setAdjustNewUsable(e.target.value)}
                        />
                        <input
                          className="input flex-1 bg-white"
                          placeholder="Lý do điều chỉnh *"
                          value={adjustReason}
                          onChange={(e) => setAdjustReason(e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => submitAdjustment(r)}
                          className="btn-primary min-h-[32px] px-3 py-1"
                        >
                          Lưu
                        </button>
                      </div>
                    )}
                    {adjList.length > 0 && (
                      <div className="text-[11px] text-[#475569]">
                        Lịch sử điều chỉnh:{' '}
                        {adjList
                          .map((a) => `${a.previous_usable_qty} → ${a.new_usable_qty} (${a.reason})`)
                          .join(' | ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {showAddForm && (
            <form
              onSubmit={async (e) => {
                await addReceipt(e);
                setShowAddForm(false);
              }}
              className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="label">Vận đơn liên quan</label>
                  <select
                    className="input bg-white text-xs sm:text-sm"
                    value={recShipmentId}
                    onChange={(e) => setRecShipmentId(e.target.value)}
                  >
                    <option value="">Không chọn</option>
                    {shipments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.tracking_code ?? s.carrier_name ?? s.id.slice(0, 6)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Số lượng dự kiến *</label>
                  <input
                    className="input num bg-white text-xs sm:text-sm"
                    type="number"
                    min={0}
                    value={recExpected}
                    onChange={(e) => setRecExpected(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Kho thực nhận</label>
                  <input
                    className="input num bg-white text-xs sm:text-sm"
                    type="number"
                    min={0}
                    value={recReceived}
                    onChange={(e) => setRecReceived(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Số thiếu</label>
                  <input
                    className="input num bg-white text-xs sm:text-sm"
                    type="number"
                    min={0}
                    value={recMissing}
                    onChange={(e) => setRecMissing(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Số lỗi</label>
                  <input
                    className="input num bg-white text-xs sm:text-sm"
                    type="number"
                    min={0}
                    value={recDamaged}
                    onChange={(e) => setRecDamaged(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Số dùng được (bán được)</label>
                  <input
                    className="input num bg-white text-xs sm:text-sm"
                    type="number"
                    min={0}
                    value={recUsable}
                    onChange={(e) => setRecUsable(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-[220px] flex-1">
                  <label className="label">
                    Mã phiếu kho chống ghi trùng <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
                  </label>
                  <input
                    className="input bg-white text-xs"
                    value={recDedupKey}
                    onChange={(e) => setRecDedupKey(e.target.value)}
                  />
                </div>
                <button type="submit" disabled={saving} className="btn-primary min-h-[36px] px-4 py-1.5 text-xs">
                  <Plus size={14} /> Lưu phiếu kiểm kho
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {err && (
        <div className="flex items-start gap-2 rounded-[12px] bg-[#FDECEE] px-3.5 py-2.5 text-xs font-semibold text-[#A4202E]">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {infoMsg && (
        <div className="rounded-[12px] bg-[#ECF3FE] px-3.5 py-2 text-xs font-semibold text-[#0B47CF]">
          {infoMsg}
        </div>
      )}
    </div>
  );
}
