'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Pencil, Plus, Trash2, Truck, Wrench } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { validateFreightRateTiers } from '@/lib/ai/freight-validator';
import { formatVND } from '@/lib/economics-engine';
import { PROCUREMENT_CONCEPT_FORMULAS } from '@/lib/ui-mode-hints';
import TermHelpTip from '@/components/ui/TermHelpTip';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import type { FreightRateLine } from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';

const numOrNull = (raw: string): number | null => parseLocaleNumber(raw);

function parseDraftDiffFields(sourceRef: string | null | undefined): string[] {
  if (!sourceRef) return [];
  try {
    const parsed = JSON.parse(sourceRef) as { differingFields?: unknown };
    return Array.isArray(parsed.differingFields)
      ? parsed.differingFields.filter((f): f is string => typeof f === 'string')
      : [];
  } catch {
    return [];
  }
}

export default function BatchFreightRatesPanel({
  batchId,
  lines,
  onChanged,
}: {
  batchId: string;
  lines: FreightRateLine[];
  onChanged: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [carrierName, setCarrierName] = useState('');
  const [destination, setDestination] = useState('');
  const [minValue, setMinValue] = useState('');
  const [maxValue, setMaxValue] = useState('');
  const [boundaryRule, setBoundaryRule] = useState<FreightRateLine['boundary_rule']>('unspecified');
  const [chargeMethod, setChargeMethod] = useState<FreightRateLine['charge_method']>('unknown');
  const [divisor, setDivisor] = useState('');
  const [unitRate, setUnitRate] = useState('');
  const [isFromPrice, setIsFromPrice] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function resetForm() {
    setEditingId(null);
    setCarrierName('');
    setDestination('');
    setMinValue('');
    setMaxValue('');
    setBoundaryRule('unspecified');
    setChargeMethod('unknown');
    setDivisor('');
    setUnitRate('');
    setIsFromPrice(false);
    setErr(null);
  }

  function startEditLine(line: FreightRateLine) {
    setEditingId(line.id);
    setCarrierName(line.carrier_name);
    setDestination(line.destination);
    setMinValue(String(line.min_value));
    setMaxValue(line.max_value !== null ? String(line.max_value) : '');
    setBoundaryRule(line.boundary_rule);
    setChargeMethod(line.charge_method);
    setDivisor(line.volumetric_divisor !== null ? String(line.volumetric_divisor) : '');
    setUnitRate(line.unit_rate !== null ? String(line.unit_rate) : '');
    setIsFromPrice(line.is_from_price);
    setShowAddForm(true);
    setErr(null);
  }

  async function saveLine(e: React.FormEvent) {
    e.preventDefault();
    const minNum = numOrNull(minValue);
    const maxNum = numOrNull(maxValue);
    const rateNum = numOrNull(unitRate);
    const divNum = numOrNull(divisor);

    if (!carrierName.trim() || !destination.trim() || minNum === null || minNum < 0) {
      setErr('Hãy nhập tên hãng vận chuyển, điểm đến và mức cân bắt đầu của bậc.');
      return;
    }
    if (maxNum !== null && maxNum < minNum) {
      setErr('Mức tối đa của bậc phải lớn hơn hoặc bằng mức bắt đầu.');
      return;
    }

    setSaving(true);
    setErr(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setErr('Phiên đăng nhập đã hết hạn.');
      setSaving(false);
      return;
    }

    const rowPayload = {
      carrier_name: carrierName.trim(),
      destination: destination.trim(),
      tier_basis: 'weight_kg' as const,
      min_value: minNum,
      max_value: maxNum,
      boundary_rule: boundaryRule,
      charge_method: chargeMethod,
      volumetric_divisor: divNum !== null && divNum > 0 ? divNum : null,
      unit_rate: rateNum !== null && rateNum >= 0 ? rateNum : null,
      is_from_price: isFromPrice,
      status: 'confirmed' as const,
    };

    const { error } = editingId
      ? await runWithRetry(() =>
          supabase.from('freight_rate_lines').update(rowPayload).eq('id', editingId)
        )
      : await runWithRetry(() =>
          supabase.from('freight_rate_lines').insert({
            user_id: user.id,
            batch_id: batchId,
            ...rowPayload,
          })
        );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    if (editingId) {
      resetForm();
      setShowAddForm(false);
    } else {
      setMinValue('');
      setMaxValue('');
      setUnitRate('');
      setIsFromPrice(false);
    }
    onChanged();
  }

  async function applyStandardBoundaryRuleToAdjacent(rowIndices: number[]) {
    const targetIds = rowIndices
      .map((idx) => lines[idx])
      .filter((l): l is FreightRateLine => Boolean(l) && l.boundary_rule === 'unspecified')
      .map((l) => l.id);
    if (targetIds.length === 0) return;

    setSaving(true);
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient()
        .from('freight_rate_lines')
        .update({ boundary_rule: 'min_inclusive_max_exclusive' })
        .in('id', targetIds)
    );
    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function removeLine(id: string) {
    if (editingId === id) {
      resetForm();
      setShowAddForm(false);
    }
    const { error } = await runWithRetry(() =>
      createClient().from('freight_rate_lines').delete().eq('id', id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function confirmLine(id: string) {
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient()
        .from('freight_rate_lines')
        .update({ status: 'confirmed' })
        .eq('id', id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function confirmAllDraftLines() {
    const draftIds = lines.filter((l) => l.status === 'draft').map((l) => l.id);
    if (draftIds.length === 0) return;
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient()
        .from('freight_rate_lines')
        .update({ status: 'confirmed' })
        .in('id', draftIds)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  const draftCount = lines.filter((l) => l.status === 'draft').length;
  const tierValidation = validateFreightRateTiers(lines);
  const hasOverlapIssue = tierValidation.issues.some((i) => i.code === 'overlapping_tiers');
  const boundaryIssueRows = Array.from(
    new Set(
      tierValidation.issues
        .filter((i) => i.code === 'unspecified_boundary_at_adjacent_tiers')
        .flatMap((i) => i.rowIndices)
    )
  );

  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
        <div className="flex items-center gap-2">
          <Truck size={17} className="text-[#0B47CF]" />
          <h2 className="flex items-center text-base font-bold text-[#0B1321]">
            <span>Biểu cước vận chuyển ({lines.length})</span>
            <TermHelpTip
              term={PROCUREMENT_CONCEPT_FORMULAS[3].term}
              formula={PROCUREMENT_CONCEPT_FORMULAS[3].formula}
              meaning={PROCUREMENT_CONCEPT_FORMULAS[3].meaning}
            />
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {draftCount > 0 && (
            <button
              type="button"
              onClick={confirmAllDraftLines}
              className="btn-primary min-h-[34px] px-3 py-1.5 text-xs"
            >
              <CheckCircle2 size={14} /> Xác nhận tất cả ({draftCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (showAddForm) {
                resetForm();
                setShowAddForm(false);
              } else {
                resetForm();
                setShowAddForm(true);
              }
            }}
            className={showAddForm ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
          >
            {showAddForm ? 'Đóng biểu mẫu' : (<><Plus size={14} /> Thêm bậc cước</>)}
          </button>
        </div>
      </div>

      {tierValidation.issues.length > 0 && (
        <div className="space-y-2 rounded-[12px] border border-[#A4202E]/30 bg-[#FDECEE] px-3.5 py-3 text-xs text-[#A4202E]">
          <div className="flex items-center gap-1.5 font-bold">
            <AlertTriangle size={14} />
            <span>Cảnh báo tính liên tục của bậc cước:</span>
          </div>
          <ul className="list-disc space-y-0.5 pl-5 font-medium">
            {tierValidation.issues.map((issue, idx) => (
              <li key={`${issue.code}-${idx}`}>{issue.message}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#A4202E]/15 pt-2 text-[11px] text-[#7F1D1D]">
            <span>
              {hasOverlapIssue
                ? 'Gợi ý: Nếu bạn vừa thêm bậc nối, hãy bấm "Sửa" hoặc xóa bậc cũ bị trùng khoảng cân (ví dụ giữ 0–50 và 50–200, xóa bậc 60–200 cũ).'
                : 'Gợi ý: Bấm "Sửa" ở bậc cước bên dưới để chọn quy tắc điểm biên (hoặc áp dụng nhanh quy tắc chuẩn).'}
            </span>
            {boundaryIssueRows.length > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => applyStandardBoundaryRuleToAdjacent(boundaryIssueRows)}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-bold text-[#0B47CF] shadow-sm hover:bg-[#ECF3FE]"
              >
                <Wrench size={12} /> Áp dụng quy tắc chuẩn (gồm đầu dưới, không gồm đầu trên)
              </button>
            )}
          </div>
        </div>
      )}

      {lines.length > 0 && (
        <div className="space-y-2">
          {lines.map((l) => {
            const isDraft = l.status === 'draft';
            const diffFields = parseDraftDiffFields(l.source_ref);
            const isBeingEdited = editingId === l.id;
            return (
              <div
                key={l.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-[12px] border px-3.5 py-2.5 text-xs ${
                  isBeingEdited
                    ? 'border-[#0B47CF] bg-[#ECF3FE]/70'
                    : isDraft
                    ? 'border-[#B45309]/40 bg-[#FFF7ED]'
                    : 'border-[#DCE6F5] bg-[#F5F8FE]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-[#0B1321]">
                    <span>
                      {l.carrier_name} → {l.destination} · Bậc{' '}
                      <span className="num">
                        {l.min_value} – {l.max_value ?? 'trở lên'} kg
                      </span>
                    </span>
                    {isDraft ? (
                      <span className="rounded-full bg-[#B45309]/15 px-2 py-0.5 text-[10px] font-bold text-[#9A3412]">
                        Nháp — chưa vào tính toán
                      </span>
                    ) : (
                      <span className="rounded-full bg-[#E6F6EC] px-2 py-0.5 text-[10px] font-bold text-[#15803D]">
                        Đã xác nhận
                      </span>
                    )}
                    {diffFields.length > 0 && (
                      <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                        Lệch giữa 2 lượt AI: {diffFields.join(', ')}
                      </span>
                    )}
                  </div>
                  <div className="text-[#475569]">
                    Đơn giá:{' '}
                    <b className="num text-[#0B47CF]">
                      {l.is_from_price
                        ? 'Giá "từ" (không cộng tổng)'
                        : l.unit_rate !== null
                        ? `${formatVND(l.unit_rate)}/kg`
                        : 'Chưa rõ'}
                    </b>{' '}
                    · Quy tắc cân:{' '}
                    {l.charge_method === 'actual_weight'
                      ? 'Cân thực'
                      : l.charge_method === 'volumetric_weight'
                      ? `Cân quy đổi (÷${l.volumetric_divisor ?? '?'})`
                      : l.charge_method === 'chargeable_max'
                      ? `Lấy số lớn hơn (÷${l.volumetric_divisor ?? '?'})`
                      : 'Chưa rõ hãng lấy cân nào'}
                    {l.boundary_rule !== 'unspecified' && (
                      <>
                        {' · Điểm biên: '}
                        {l.boundary_rule === 'both_inclusive'
                          ? 'Gồm cả 2 đầu'
                          : l.boundary_rule === 'min_inclusive_max_exclusive'
                          ? 'Gồm đầu dưới, không gồm đầu trên'
                          : 'Không gồm đầu dưới, gồm đầu trên'}
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {isDraft && (
                    <button
                      type="button"
                      onClick={() => confirmLine(l.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#15803D] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#166534]"
                    >
                      <CheckCircle2 size={13} /> Xác nhận
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Sửa bậc cước"
                    onClick={() => startEditLine(l)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#DCE6F5] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B47CF] hover:bg-[#ECF3FE]"
                  >
                    <Pencil size={12} /> Sửa
                  </button>
                  <button
                    type="button"
                    aria-label="Xóa dòng cước"
                    onClick={() => removeLine(l.id)}
                    className="rounded-lg p-1.5 text-[#A4202E] hover:bg-[#FDECEE]"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lines.length === 0 && !showAddForm && (
        <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
          Chưa có bậc cước nào
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={saveLine}
          className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
        >
          {editingId && (
            <div className="flex items-center justify-between border-b border-[#DCE6F5] pb-2 text-xs font-bold text-[#0B47CF]">
              <span>Đang sửa bậc cước</span>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowAddForm(false);
                }}
                className="text-xs font-semibold text-[#475569] hover:underline"
              >
                Hủy sửa
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Hãng vận chuyển *</label>
              <input
                className="input bg-white text-xs sm:text-sm"
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Điểm đến *</label>
              <input
                className="input bg-white text-xs sm:text-sm"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Từ mức cân (kg) *</label>
              <input
                className="input num bg-white text-xs sm:text-sm"
                type="number"
                min={0}
                step="any"
                value={minValue}
                onChange={(e) => setMinValue(e.target.value)}
              />
            </div>
            <div>
              <label className="label">
                Đến mức cân (kg) <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
              </label>
              <input
                className="input num bg-white text-xs sm:text-sm"
                type="number"
                min={0}
                step="any"
                value={maxValue}
                onChange={(e) => setMaxValue(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Đơn giá cước (VNĐ/kg)</label>
              <MoneyInput
                className="input num bg-white text-xs sm:text-sm"
                value={unitRate}
                onValueChange={(val) => setUnitRate(val)}
              />
            </div>
            <div>
              <label className="label">Cách tính cân</label>
              <select
                className="input bg-white text-xs sm:text-sm"
                value={chargeMethod}
                onChange={(e) => setChargeMethod(e.target.value as FreightRateLine['charge_method'])}
              >
                <option value="unknown">Chưa rõ</option>
                <option value="actual_weight">Tính theo cân thực tế</option>
                <option value="volumetric_weight">Tính theo cân quy đổi</option>
                <option value="chargeable_max">Lấy số lớn hơn (cân thực / quy đổi)</option>
                <option value="weight_no_volumetric">Cân kg không quy đổi</option>
              </select>
            </div>
            <div>
              <label className="label">
                Hệ số chia quy đổi <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
              </label>
              <input
                className="input num bg-white text-xs sm:text-sm"
                type="number"
                min={1}
                step="any"
                value={divisor}
                onChange={(e) => setDivisor(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Quy tắc điểm biên</label>
              <select
                className="input bg-white text-xs sm:text-sm"
                value={boundaryRule}
                onChange={(e) => setBoundaryRule(e.target.value as FreightRateLine['boundary_rule'])}
              >
                <option value="unspecified">Chưa rõ</option>
                <option value="both_inclusive">Bao gồm cả 2 đầu bậc</option>
                <option value="min_inclusive_max_exclusive">Gồm đầu dưới, không gồm đầu trên</option>
                <option value="min_exclusive_max_inclusive">Không gồm đầu dưới, gồm đầu trên</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E7EEF9] pt-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#475569]">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#0B47CF]"
                checked={isFromPrice}
                onChange={(e) => setIsFromPrice(e.target.checked)}
              />
              <span>Giá chào &quot;từ...&quot; (chưa chốt mức cố định)</span>
            </label>
            <button type="submit" className="btn-primary min-h-[36px] px-4 py-1.5 text-xs" disabled={saving}>
              <Plus size={14} /> {editingId ? 'Lưu cập nhật' : 'Lưu bậc cước'}
            </button>
          </div>
        </form>
      )}

      {err && (
        <div className="flex items-start gap-2 rounded-[12px] bg-[#FDECEE] px-3 py-2 text-xs font-semibold text-[#A4202E]">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
    </section>
  );
}
