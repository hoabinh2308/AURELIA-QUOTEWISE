'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  GitFork,
  Plus,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  calculateReadyToSellStages,
  evaluateMultiQuoteImportOption,
  formatVND,
} from '@/lib/economics-engine';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type {
  Batch,
  ImportOptionKind,
  ImportOptionRecord,
  Quote,
} from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';

interface DraftAllocation {
  quoteId: string;
  supplierName: string;
  allocatedQty: string;
  unitCostVnd: string;
  freightAmountVnd: string;
  cashRequiredTodayVnd: string;
}

interface DraftStage {
  stageKey: string;
  stageLabel: string;
  minDays: string;
  maxDays: string;
  confirmedBy: string;
}

function numOrNull(raw: string): number | null {
  const cleaned = raw.trim().replaceAll(',', '');
  if (!cleaned) return null;
  const num = parseLocaleNumber(raw) ?? Number.NaN;
  return Number.isFinite(num) && num >= 0 ? num : null;
}

const DEFAULT_STAGE_SLOTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'factory', label: 'Xưởng giao hàng' },
  { key: 'consolidation_hub', label: 'Kho gom trung chuyển' },
  { key: 'customs_clearance', label: 'Vận chuyển chính & thông quan' },
  { key: 'warehouse', label: 'Về kho & kiểm dùng được' },
];

export default function BatchImportOptionsPanel({
  batch,
  quotes,
  importOptions,
  onChanged,
}: {
  batch: Batch;
  quotes: Quote[];
  importOptions: ImportOptionRecord[];
  onChanged: () => void;
}) {
  const [name, setName] = useState('');
  const [optionKind, setOptionKind] = useState<ImportOptionKind>('multi_factory');
  const [startDate, setStartDate] = useState('');
  const [targetReadyDate, setTargetReadyDate] = useState(batch.required_delivery_date ?? '');
  const [selectionNotes, setSelectionNotes] = useState('');

  const [allocations, setAllocations] = useState<DraftAllocation[]>([
    {
      quoteId: '',
      supplierName: '',
      allocatedQty: '',
      unitCostVnd: '',
      freightAmountVnd: '',
      cashRequiredTodayVnd: '',
    },
  ]);

  const [stages, setStages] = useState<DraftStage[]>(
    DEFAULT_STAGE_SLOTS.map((s) => ({
      stageKey: s.key,
      stageLabel: s.label,
      minDays: '',
      maxDays: '',
      confirmedBy: '',
    }))
  );

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const previewEval = useMemo(
    () =>
      evaluateMultiQuoteImportOption({
        optionKind,
        targetQuantity: batch.target_quantity,
        allocations: allocations.map((a) => ({
          quoteId: a.quoteId || null,
          supplierName:
            a.supplierName.trim() ||
            quotes.find((q) => q.id === a.quoteId)?.supplier_name ||
            'Chưa chọn xưởng',
          allocatedQty: numOrNull(a.allocatedQty),
          unitCostVnd: numOrNull(a.unitCostVnd),
          freightAmountVnd: numOrNull(a.freightAmountVnd),
          cashRequiredTodayVnd: numOrNull(a.cashRequiredTodayVnd),
        })),
      }),
    [optionKind, batch.target_quantity, allocations, quotes]
  );

  const filledStages = useMemo(
    () => stages.filter((s) => s.minDays.trim() !== '' || s.maxDays.trim() !== ''),
    [stages]
  );

  const stageEval = useMemo(
    () =>
      calculateReadyToSellStages({
        startDateIso: startDate || null,
        targetReadyDateIso: targetReadyDate || null,
        stages: filledStages.map((s) => ({
          stageKey: s.stageKey,
          stageLabel: s.stageLabel,
          minDays: numOrNull(s.minDays),
          maxDays: numOrNull(s.maxDays),
          confirmedBy: s.confirmedBy.trim() || null,
        })),
      }),
    [startDate, targetReadyDate, filledStages]
  );

  async function handleSaveImportOption(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInfo(null);

    if (!name.trim()) {
      setErr('Hãy đặt tên cho phương án ghép / chia đợt.');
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

    const mappedAllocations = allocations.map((a) => ({
      quote_id: a.quoteId || null,
      supplier_name:
        sanitizeTextForStorage(
          a.supplierName.trim() ||
            quotes.find((q) => q.id === a.quoteId)?.supplier_name ||
            'Chưa chọn xưởng'
        ) ?? 'Chưa chọn xưởng',
      allocated_qty: numOrNull(a.allocatedQty),
      unit_cost_vnd: numOrNull(a.unitCostVnd),
      freight_amount_vnd: numOrNull(a.freightAmountVnd),
      cash_required_today_vnd: numOrNull(a.cashRequiredTodayVnd),
    }));

    const mappedStages = filledStages.map((s) => ({
      stage_key: s.stageKey,
      stage_label: s.stageLabel,
      min_days: numOrNull(s.minDays),
      max_days: numOrNull(s.maxDays),
      confirmed_by: s.confirmedBy.trim()
        ? sanitizeTextForStorage(s.confirmedBy.trim())
        : null,
    }));

    const { error } = await runWithRetry(() =>
      supabase.from('import_options').insert({
        user_id: user.id,
        batch_id: batch.id,
        name: sanitizeTextForStorage(name.trim()) ?? name.trim(),
        option_kind: optionKind,
        quote_allocations: mappedAllocations,
        lead_time_stages: mappedStages,
        start_date: startDate || null,
        total_quantity: previewEval.totalQuantity,
        total_known_cost_vnd: previewEval.totalKnownCostVnd,
        total_cash_required_today_vnd: previewEval.totalCashRequiredTodayVnd,
        blended_unit_cost_vnd: previewEval.blendedUnitCostVnd,
        ready_to_sell_min_days: stageEval.readyToSellMinDays,
        ready_to_sell_max_days: stageEval.readyToSellMaxDays,
        ready_to_sell_earliest_date: stageEval.earliestReadyDate,
        ready_to_sell_latest_date: stageEval.latestReadyDate,
        selection_notes: selectionNotes.trim()
          ? sanitizeTextForStorage(selectionNotes.trim())
          : null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setName('');
    setSelectionNotes('');
    setAllocations([
      {
        quoteId: '',
        supplierName: '',
        allocatedQty: '',
        unitCostVnd: '',
        freightAmountVnd: '',
        cashRequiredTodayVnd: '',
      },
    ]);
    setInfo('Đã lưu phương án ghép / chia đợt.');
    onChanged();
  }

  async function handleDeleteOption(optionId: string) {
    const supabase = createClient();
    const { error } = await runWithRetry(() =>
      supabase.from('import_options').delete().eq('id', optionId)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0B1321]">
            <GitFork size={18} className="text-[#0B47CF]" /> Ghép nhiều báo giá và lịch
            sẵn sàng bán theo chặng
          </h2>
          <p className="mt-1 text-xs text-[#475569]">
            Chia sản lượng cho nhiều xưởng hoặc tách thành nhiều đợt nhập, kèm tính thời gian sẵn
            sàng bán theo từng chặng xác nhận (chỉ có mốc hãng giao thì để trống).
          </p>
        </div>
        <span className="badge bg-[#ECF3FE] text-[#0B47CF]">{importOptions.length} phương án ghép</span>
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

      <form
        onSubmit={handleSaveImportOption}
        className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFF] p-4 text-xs"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label className="text-[11px] font-semibold text-[#475569]">Tên phương án ghép *</label>
            <input
              className="input mt-1 text-xs"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên phương án (ví dụ: chia xưởng chính và xưởng phụ)"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-[#475569]">Kiểu phương án</label>
            <select
              className="input mt-1 text-xs"
              value={optionKind}
              onChange={(e) => setOptionKind(e.target.value as ImportOptionKind)}
            >
              <option value="multi_factory">Ghép nhiều xưởng cùng đợt</option>
              <option value="split_batch">Chia nhiều đợt nhập nhỏ</option>
              <option value="single">Đơn xưởng kèm lộ trình chặng</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-[#475569]">Ghi chú phương án</label>
            <input
              className="input mt-1 text-xs"
              value={selectionNotes}
              onChange={(e) => setSelectionNotes(e.target.value)}
              placeholder="Lý do chia đơn / giới hạn vốn"
            />
          </div>
        </div>

        {/* Danh sách phân bổ báo giá */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#0F172A]">Phân bổ theo từng báo giá / đợt</span>
            <button
              type="button"
              onClick={() =>
                setAllocations((prev) => [
                  ...prev,
                  {
                    quoteId: '',
                    supplierName: '',
                    allocatedQty: '',
                    unitCostVnd: '',
                    freightAmountVnd: '',
                    cashRequiredTodayVnd: '',
                  },
                ])
              }
              className="font-bold text-[#0B47CF] hover:underline"
            >
              + Thêm nhánh xưởng / đợt
            </button>
          </div>

          {allocations.map((row, idx) => (
            <div
              key={idx}
              className="grid gap-2 rounded-[10px] border border-[#DCE6F5] bg-white p-2.5 sm:grid-cols-6"
            >
              <select
                className="input text-xs"
                value={row.quoteId}
                onChange={(e) => {
                  const chosen = quotes.find((q) => q.id === e.target.value);
                  setAllocations((prev) =>
                    prev.map((x, j) =>
                      j === idx
                        ? {
                            ...x,
                            quoteId: e.target.value,
                            supplierName: chosen ? chosen.supplier_name : x.supplierName,
                          }
                        : x
                    )
                  );
                }}
              >
                <option value="">Chọn báo giá (tùy chọn)</option>
                {quotes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.supplier_name}
                  </option>
                ))}
              </select>
              <input
                className="input text-xs"
                placeholder="Tên xưởng / đợt"
                value={row.supplierName}
                onChange={(e) =>
                  setAllocations((prev) =>
                    prev.map((x, j) => (j === idx ? { ...x, supplierName: e.target.value } : x))
                  )
                }
              />
              <input
                className="input text-xs"
                type="number"
                min="1"
                step="any"
                placeholder="Số lượng"
                value={row.allocatedQty}
                onChange={(e) =>
                  setAllocations((prev) =>
                    prev.map((x, j) => (j === idx ? { ...x, allocatedQty: e.target.value } : x))
                  )
                }
              />
              <MoneyInput
                className="input num text-xs"
                placeholder="Đơn giá (VND)"
                value={row.unitCostVnd}
                onValueChange={(val) =>
                  setAllocations((prev) =>
                    prev.map((x, j) => (j === idx ? { ...x, unitCostVnd: val } : x))
                  )
                }
              />
              <MoneyInput
                className="input num text-xs"
                placeholder="Cước nhánh (VND)"
                value={row.freightAmountVnd}
                onValueChange={(val) =>
                  setAllocations((prev) =>
                    prev.map((x, j) =>
                      j === idx ? { ...x, freightAmountVnd: val } : x
                    )
                  )
                }
              />
              <div className="flex gap-1">
                <MoneyInput
                  className="input num flex-1 text-xs"
                  placeholder="Chuyển hôm nay"
                  value={row.cashRequiredTodayVnd}
                  onValueChange={(val) =>
                    setAllocations((prev) =>
                      prev.map((x, j) =>
                        j === idx ? { ...x, cashRequiredTodayVnd: val } : x
                      )
                    )
                  }
                />
                {allocations.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setAllocations((prev) => prev.filter((_, j) => j !== idx))
                    }
                    className="rounded px-2 text-[#A4202E] hover:bg-[#FDECEE]"
                  >
                    Xóa
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Tính ngày sẵn sàng bán theo từng chặng */}
        <div className="space-y-2 border-t border-[#DCE6F5] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold text-[#0F172A]">
              <CalendarClock size={14} className="text-[#0B47CF]" /> Các chặng ngày sẵn sàng bán
              (tính lùi từ hạn mở bán)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[11px] text-[#475569]">
                Ngày đặt đơn:{' '}
                <input
                  type="date"
                  className="input ml-1 inline-block w-auto text-xs"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </label>
              <label className="text-[11px] text-[#475569]">
                Hạn cần sẵn sàng bán:{' '}
                <input
                  type="date"
                  className="input ml-1 inline-block w-auto text-xs"
                  value={targetReadyDate}
                  onChange={(e) => setTargetReadyDate(e.target.value)}
                />
              </label>
            </div>
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            {stages.map((st, idx) => (
              <div
                key={st.stageKey}
                className="grid grid-cols-12 items-center gap-2 rounded-[10px] border border-[#DCE6F5] bg-white p-2"
              >
                <span className="col-span-5 font-semibold text-[#0F172A]">{st.stageLabel}</span>
                <input
                  type="number"
                  min="0"
                  className="input col-span-2 text-xs"
                  placeholder="Từ"
                  value={st.minDays}
                  onChange={(e) =>
                    setStages((prev) =>
                      prev.map((x, j) => (j === idx ? { ...x, minDays: e.target.value } : x))
                    )
                  }
                />
                <input
                  type="number"
                  min="0"
                  className="input col-span-2 text-xs"
                  placeholder="Đến"
                  value={st.maxDays}
                  onChange={(e) =>
                    setStages((prev) =>
                      prev.map((x, j) => (j === idx ? { ...x, maxDays: e.target.value } : x))
                    )
                  }
                />
                <input
                  className="input col-span-3 text-xs"
                  placeholder="Người xác nhận"
                  value={st.confirmedBy}
                  onChange={(e) =>
                    setStages((prev) =>
                      prev.map((x, j) => (j === idx ? { ...x, confirmedBy: e.target.value } : x))
                    )
                  }
                />
              </div>
            ))}
          </div>
        </div>

        {/* Xem trước kết quả từ engine */}
        <div className="grid gap-3 rounded-[10px] border border-[#DCE6F5] bg-white p-3 sm:grid-cols-3">
          <div>
            <div className="text-[11px] text-[#475569]">Phải chuyển hôm nay (ghép)</div>
            <div className="font-mono font-bold text-[#0B47CF]">
              {previewEval.totalCashRequiredTodayVnd !== null
                ? formatVND(previewEval.totalCashRequiredTodayVnd)
                : 'Chờ xác nhận'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#475569]">Giá vốn bình quân / SP</div>
            <div className="font-mono font-bold text-[#0F172A]">
              {previewEval.blendedUnitCostVnd !== null
                ? formatVND(previewEval.blendedUnitCostVnd)
                : 'Chờ xác nhận'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#475569]">Sẵn sàng bán theo chặng</div>
            <div className="font-semibold text-[#15803D]">
              {stageEval.readyToSellMinDays !== null
                ? `${stageEval.readyToSellMinDays} – ${stageEval.readyToSellMaxDays} ngày`
                : 'Chưa đủ chặng ngày'}
            </div>
            {stageEval.latestOrderDeadlineIso && (
              <div className="text-[10px] text-[#8A5A00]">
                Hạn muộn nhất đặt hàng: {stageEval.latestOrderDeadlineIso}
              </div>
            )}
          </div>
        </div>
        {(previewEval.question || stageEval.notice) && (
          <div className="space-y-1 text-[11px] text-[#8A5A00]">
            {previewEval.question && <div>{previewEval.question}</div>}
            {stageEval.notice && <div>{stageEval.notice}</div>}
          </div>
        )}

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary px-4 py-2 text-xs">
            <Plus size={14} /> Lưu phương án ghép
          </button>
        </div>
      </form>

      {/* Danh sách đã lưu */}
      {importOptions.length > 0 && (
        <div className="space-y-2">
          {importOptions.map((opt) => (
            <div
              key={opt.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#DCE6F5] bg-white p-3.5 text-xs"
            >
              <div>
                <div className="font-bold text-[#0B1321]">{opt.name}</div>
                <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-[#475569]">
                  <span>Số nhánh: {opt.quote_allocations.length}</span>
                  <span>
                    Tổng SL: <strong>{opt.total_quantity ?? 'Chưa chốt'}</strong>
                  </span>
                  <span>
                    Chuyển hôm nay:{' '}
                    <strong className="text-[#0B47CF]">
                      {opt.total_cash_required_today_vnd !== null
                        ? formatVND(Number(opt.total_cash_required_today_vnd))
                        : 'Chờ xác nhận'}
                    </strong>
                  </span>
                  <span>
                    Giá vốn bình quân:{' '}
                    <strong>
                      {opt.blended_unit_cost_vnd !== null
                        ? formatVND(Number(opt.blended_unit_cost_vnd))
                        : 'Chờ xác nhận'}
                    </strong>
                  </span>
                  {opt.ready_to_sell_earliest_date && opt.ready_to_sell_latest_date && (
                    <span>
                      Sẵn sàng bán:{' '}
                      <strong className="text-[#15803D]">
                        {opt.ready_to_sell_earliest_date} → {opt.ready_to_sell_latest_date}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDeleteOption(opt.id)}
                className="rounded-lg p-1.5 text-[#A4202E] hover:bg-[#FDECEE]"
                title="Xóa phương án ghép"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
