'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Plus,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { evaluateBatchCashFlow, formatVND } from '@/lib/economics-engine';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type {
  BatchCashEntryRecord,
  CashEntryDirection,
  PaymentRecord,
  SalesSettlementRecord,
} from '@/types/database';
import EmptyStateCard from '@/components/layout/EmptyStateCard';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';

const DIRECTION_LABELS: Record<CashEntryDirection, string> = {
  outflow: 'Chi tiền ra',
  inflow: 'Thu tiền về',
};

const CATEGORY_LABELS: Record<string, string> = {
  deposit: 'Đặt cọc hoặc tạm ứng',
  balance_payment: 'Thanh toán phần còn lại',
  freight: 'Cước vận chuyển',
  platform_payout: 'Tiền sàn quyết toán về',
  compensation: 'Bồi thường đã nhận',
  other: 'Khoản thu/chi khác',
};

export default function BatchCashFlowPanel({
  batchId,
  cashEntries,
  payments,
  settlements,
  onChanged,
}: {
  batchId: string;
  cashEntries: BatchCashEntryRecord[];
  payments: PaymentRecord[];
  settlements: SalesSettlementRecord[];
  onChanged: () => void;
}) {
  const [entryDate, setEntryDate] = useState('');
  const [direction, setDirection] = useState<CashEntryDirection>('outflow');
  const [category, setCategory] = useState('deposit');
  const [amount, setAmount] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const flow = useMemo(
    () =>
      evaluateBatchCashFlow(
        cashEntries.map((c) => ({
          id: c.id,
          entryDate: c.entry_date,
          direction: c.direction,
          amount: Number(c.amount),
          category: c.category,
        }))
      ),
    [cashEntries]
  );

  const maxAbsCumulative = useMemo(() => {
    if (flow.dailySeries.length === 0) return 1;
    let maxVal = 1;
    for (const pt of flow.dailySeries) {
      maxVal = Math.max(maxVal, Math.abs(pt.cumulativeBalance));
    }
    return maxVal;
  }, [flow.dailySeries]);

  async function handleAddEntry(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInfo(null);

    if (!entryDate) {
      setErr('Hãy chọn ngày phát sinh thu/chi thực tế.');
      return;
    }
    const parsedAmount = parseLocaleNumber(amount) ?? Number.NaN;
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErr('Hãy nhập số tiền thu hoặc chi hợp lệ (> 0).');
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

    const { error } = await runWithRetry(() =>
      supabase.from('batch_cash_entries').insert({
        user_id: user.id,
        batch_id: batchId,
        entry_date: entryDate,
        direction,
        category,
        amount: parsedAmount,
        source_kind: 'manual',
        source_ref: sourceRef.trim() ? sanitizeTextForStorage(sourceRef.trim()) : null,
        notes: notes.trim() ? sanitizeTextForStorage(notes.trim()) : null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setAmount('');
    setSourceRef('');
    setNotes('');
    setInfo('Đã ghi bút toán dòng tiền thực vào sổ lô.');
    onChanged();
  }

  async function handleSyncFromPaymentsAndSettlements() {
    setErr(null);
    setInfo(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    const existingRefs = new Set(cashEntries.map((c) => c.source_ref ?? ''));
    const toInsert: Array<{
      user_id: string;
      batch_id: string;
      entry_date: string;
      direction: CashEntryDirection;
      category: string;
      amount: number;
      source_kind: 'payment' | 'settlement';
      source_ref: string;
      notes: string | null;
    }> = [];

    for (const p of payments) {
      const paid = Number(p.paid_amount);
      if (paid <= 0) continue;
      const refKey = `pay:${p.id}`;
      if (existingRefs.has(refKey)) continue;
      const d = (p.paid_at ?? p.due_date ?? p.created_at).slice(0, 10);
      toInsert.push({
        user_id: user.id,
        batch_id: batchId,
        entry_date: d,
        direction: 'outflow',
        category: 'balance_payment',
        amount: paid,
        source_kind: 'payment',
        source_ref: refKey,
        notes: p.milestone_label,
      });
    }

    for (const s of settlements) {
      if (s.settlement_amount === null || Number(s.settlement_amount) <= 0) continue;
      const refKey = `set:${s.id}`;
      if (existingRefs.has(refKey)) continue;
      const d = (s.settled_at ?? s.created_at).slice(0, 10);
      toInsert.push({
        user_id: user.id,
        batch_id: batchId,
        entry_date: d,
        direction: 'inflow',
        category: 'platform_payout',
        amount: Number(s.settlement_amount),
        source_kind: 'settlement',
        source_ref: refKey,
        notes: `Quyết toán đơn ${s.order_ref}`,
      });
    }

    if (toInsert.length === 0) {
      setInfo('Chưa có khoản thu chi mới để đồng bộ.');
      return;
    }

    setSaving(true);
    const { error } = await runWithRetry(() =>
      supabase.from('batch_cash_entries').insert(toInsert)
    );
    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    setInfo(`Đã đồng bộ ${toInsert.length} khoản thu chi.`);
    onChanged();
  }

  async function handleDeleteEntry(id: string) {
    const supabase = createClient();
    const { error } = await runWithRetry(() =>
      supabase.from('batch_cash_entries').delete().eq('id', id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE6F5] pb-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0B1321]">
            <TrendingUp size={18} className="text-[#0B47CF]" /> Dòng tiền theo lô
          </h2>
          <p className="mt-1 text-xs text-[#475569]">{flow.warningNote}</p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSyncFromPaymentsAndSettlements}
          className="btn-ghost px-3 py-1.5 text-xs text-[#0B47CF]"
        >
          Đồng bộ từ thanh toán và quyết toán
        </button>
      </div>

      {/* Chỉ số dòng tiền */}
      <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[12px] border border-[#DCE6F5] bg-[#F8FAFF] p-3">
          <div className="text-[#475569]">Tổng chi ra theo sổ</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#A4202E]">
            {flow.totalOutflow > 0 ? formatVND(flow.totalOutflow) : 'Chưa ghi khoản chi'}
          </div>
        </div>
        <div className="rounded-[12px] border border-[#DCE6F5] bg-[#F8FAFF] p-3">
          <div className="text-[#475569]">Tổng thu về đã quyết toán</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#15803D]">
            {flow.totalInflow > 0 ? formatVND(flow.totalInflow) : 'Chưa ghi khoản thu'}
          </div>
        </div>
        <div className="rounded-[12px] border border-[#F5A623]/40 bg-[#FFF4DB]/50 p-3">
          <div className="text-[#475569]">Đỉnh vốn âm (vốn cần chuẩn bị)</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#8A5A00]">
            {flow.peakCapitalOutlay !== null
              ? formatVND(flow.peakCapitalOutlay)
              : 'Chưa có dữ liệu'}
          </div>
          {flow.peakCapitalDate && (
            <div className="mt-0.5 text-[11px] text-[#475569]">Ngày đạt đỉnh: {flow.peakCapitalDate}</div>
          )}
        </div>
        <div className="rounded-[12px] border border-[#1E8E3E]/40 bg-[#E8F5EC]/60 p-3">
          <div className="text-[#475569]">Mốc hoàn vốn dòng tiền</div>
          <div className="mt-1 font-bold text-[#15803D]">
            {flow.paybackDate
              ? `${flow.paybackDate} (${flow.paybackDays} ngày)`
              : 'Chưa thu hồi hết vốn chi'}
          </div>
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

      {/* Form ghi bút toán dòng tiền */}
      <form
        onSubmit={handleAddEntry}
        className="grid gap-3 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFF] p-4 text-xs sm:grid-cols-2 lg:grid-cols-6"
      >
        <input
          type="date"
          className="input"
          aria-label="Ngày thu chi"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
        <select
          className="input"
          value={direction}
          onChange={(e) => setDirection(e.target.value as CashEntryDirection)}
        >
          <option value="outflow">{DIRECTION_LABELS.outflow}</option>
          <option value="inflow">{DIRECTION_LABELS.inflow}</option>
        </select>
        <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
          {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
            <option key={k} value={k}>
              {lbl}
            </option>
          ))}
        </select>
        <MoneyInput
          className="input num"
          placeholder="Số tiền (VNĐ) *"
          value={amount}
          onValueChange={(val) => setAmount(val)}
        />
        <input
          className="input"
          placeholder="Ghi chú hoặc mã chứng từ"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <button type="submit" disabled={saving} className="btn-primary px-3 py-2 text-xs">
          <Plus size={14} /> Thêm bút toán
        </button>
      </form>

      {/* Biểu đồ thanh lũy kế dòng tiền từ dữ liệu thật */}
      {flow.dailySeries.length === 0 ? (
        <EmptyStateCard
          title="Chưa có bút toán dòng tiền theo lô"
          text="Ghi từng khoản chi và khoản thu theo ngày để biết lúc nào cần nhiều vốn nhất và khi nào hoàn vốn."
          action={
            <button
              type="button"
              onClick={handleSyncFromPaymentsAndSettlements}
              className="btn-ghost text-xs text-[#0B47CF]"
            >
              Đồng bộ từ thanh toán và quyết toán
            </button>
          }
        />
      ) : (
        <div className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-white p-4 text-xs">
          <div className="font-bold text-[#0F172A]">Biểu đồ lũy kế dòng tiền theo ngày (số liệu thật)</div>
          <div className="space-y-2">
            {flow.dailySeries.map((pt) => {
              const widthPct = Math.max(
                4,
                Math.round((Math.abs(pt.cumulativeBalance) / maxAbsCumulative) * 100)
              );
              const isPos = pt.cumulativeBalance >= 0;
              return (
                <div key={pt.date} className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-3 font-mono text-[11px] text-[#475569] sm:col-span-2">
                    {pt.date}
                  </span>
                  <div className="col-span-5 h-3 overflow-hidden rounded-full bg-[#F1F5F9] sm:col-span-7">
                    <div
                      className={`h-full rounded-full ${isPos ? 'bg-[#15803D]' : 'bg-[#A4202E]'}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span
                    className={`col-span-4 text-right font-mono text-[11px] font-bold sm:col-span-3 ${
                      isPos ? 'text-[#15803D]' : 'text-[#A4202E]'
                    }`}
                  >
                    {pt.cumulativeBalance > 0 ? '+' : ''}
                    {formatVND(pt.cumulativeBalance)}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="divide-y divide-[#DCE6F5] border-t border-[#DCE6F5] pt-2">
            {cashEntries.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]"
              >
                <div className="flex items-center gap-2">
                  {entry.direction === 'inflow' ? (
                    <ArrowUpRight size={14} className="text-[#15803D]" />
                  ) : (
                    <ArrowDownRight size={14} className="text-[#A4202E]" />
                  )}
                  <span className="font-mono text-[#475569]">{entry.entry_date}</span>
                  <span className="font-semibold text-[#0F172A]">
                    {CATEGORY_LABELS[entry.category] ?? entry.category}
                  </span>
                  {entry.notes && <span className="text-[#475569]">· {entry.notes}</span>}
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`font-mono font-bold ${
                      entry.direction === 'inflow' ? 'text-[#15803D]' : 'text-[#A4202E]'
                    }`}
                  >
                    {entry.direction === 'inflow' ? '+' : '-'}
                    {formatVND(Number(entry.amount))}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteEntry(entry.id)}
                    className="rounded p-1 text-[#A4202E] hover:bg-[#FDECEE]"
                    title="Xóa bút toán"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
