'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Plus,
  Split,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  allocateConsolidatedFreight,
  formatVND,
  type ConsolidatedAllocationMethod,
} from '@/lib/economics-engine';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type {
  Batch,
  ConsolidatedShipmentItemRecord,
  ConsolidatedShipmentRecord,
  Quote,
} from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import TermHelpTip from '@/components/ui/TermHelpTip';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';

const ALLOCATION_METHOD_LABELS: Record<ConsolidatedAllocationMethod, string> = {
  by_weight: 'Phân bổ theo cân nặng (kg)',
  by_value: 'Phân bổ theo giá trị hàng',
  by_package: 'Phân bổ theo số kiện',
};

function parseOptionalPos(raw: string): number | null {
  const num = parseLocaleNumber(raw);
  return num !== null && num >= 0 ? num : null;
}

export default function ConsolidatedShipmentsPanel({
  batches,
  quotes,
  shipments,
  items,
  onChanged,
}: {
  batches: Batch[];
  quotes: Quote[];
  shipments: ConsolidatedShipmentRecord[];
  items: ConsolidatedShipmentItemRecord[];
  onChanged: () => void;
}) {
  // Mọi ô số và phương thức phân bổ để trống ban đầu (không mặc định cách chia cước!)
  const [title, setTitle] = useState('');
  const [carrierName, setCarrierName] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [totalSharedFreight, setTotalSharedFreight] = useState('');
  const [allocationMethod, setAllocationMethod] = useState<'' | ConsolidatedAllocationMethod>('');

  // Thêm thành viên (xưởng / đợt) vào chuyến gom
  const [memberBatchByShip, setMemberBatchByShip] = useState<Record<string, string>>({});
  const [memberQuoteByShip, setMemberQuoteByShip] = useState<Record<string, string>>({});
  const [memberSupplierByShip, setMemberSupplierByShip] = useState<Record<string, string>>({});
  const [memberWeightByShip, setMemberWeightByShip] = useState<Record<string, string>>({});
  const [memberValueByShip, setMemberValueByShip] = useState<Record<string, string>>({});
  const [memberPackagesByShip, setMemberPackagesByShip] = useState<Record<string, string>>({});

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function handleCreateConsolidatedShipment(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInfo(null);

    if (!title.trim()) {
      setErr('Hãy nhập tên chuyến hàng gom nhiều xưởng.');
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
      supabase.from('consolidated_shipments').insert({
        user_id: user.id,
        title: sanitizeTextForStorage(title.trim()) ?? title.trim(),
        carrier_name: carrierName.trim() ? sanitizeTextForStorage(carrierName.trim()) : null,
        tracking_code: trackingCode.trim() ? sanitizeTextForStorage(trackingCode.trim()) : null,
        total_shared_freight_amount: parseOptionalPos(totalSharedFreight),
        allocation_method: allocationMethod || null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setTitle('');
    setCarrierName('');
    setTrackingCode('');
    setTotalSharedFreight('');
    setAllocationMethod('');
    setInfo('Đã tạo chuyến hàng gom. Thêm các xưởng/đợt thành viên và chọn cách phân bổ cước.');
    onChanged();
  }

  async function handleAddMember(shipId: string) {
    setErr(null);
    setInfo(null);
    const bId = memberBatchByShip[shipId] ?? '';
    if (!bId) {
      setErr('Hãy chọn đợt nhập thành viên để gắn vào chuyến hàng gom.');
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

    const qId = memberQuoteByShip[shipId] || null;
    const chosenQuote = qId ? quotes.find((q) => q.id === qId) : null;
    const supplier =
      memberSupplierByShip[shipId]?.trim() || chosenQuote?.supplier_name || null;

    const { error } = await runWithRetry(() =>
      supabase.from('consolidated_shipment_items').insert({
        user_id: user.id,
        consolidated_shipment_id: shipId,
        batch_id: bId,
        quote_id: qId,
        supplier_name: supplier ? sanitizeTextForStorage(supplier) : null,
        weight_kg: parseOptionalPos(memberWeightByShip[shipId] ?? ''),
        goods_value: parseOptionalPos(memberValueByShip[shipId] ?? ''),
        package_count: parseOptionalPos(memberPackagesByShip[shipId] ?? ''),
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setMemberBatchByShip((p) => ({ ...p, [shipId]: '' }));
    setMemberQuoteByShip((p) => ({ ...p, [shipId]: '' }));
    setMemberSupplierByShip((p) => ({ ...p, [shipId]: '' }));
    setMemberWeightByShip((p) => ({ ...p, [shipId]: '' }));
    setMemberValueByShip((p) => ({ ...p, [shipId]: '' }));
    setMemberPackagesByShip((p) => ({ ...p, [shipId]: '' }));
    onChanged();
  }

  async function handleRunAllocation(
    ship: ConsolidatedShipmentRecord,
    method: ConsolidatedAllocationMethod | null
  ) {
    setErr(null);
    setInfo(null);
    const shipItems = items.filter((i) => i.consolidated_shipment_id === ship.id);

    const alloc = allocateConsolidatedFreight({
      totalSharedFreightAmount:
        ship.total_shared_freight_amount !== null
          ? Number(ship.total_shared_freight_amount)
          : null,
      allocationMethod: method,
      items: shipItems.map((it) => {
        const bTitle = batches.find((b) => b.id === it.batch_id)?.title ?? it.batch_id.slice(0, 8);
        return {
          itemId: it.id,
          label: it.supplier_name ? `${bTitle} (${it.supplier_name})` : bTitle,
          weightKg: it.weight_kg !== null ? Number(it.weight_kg) : null,
          goodsValue: it.goods_value !== null ? Number(it.goods_value) : null,
          packageCount: it.package_count !== null ? Number(it.package_count) : null,
        };
      }),
    });

    if (!alloc.ok) {
      setErr(alloc.question ?? 'Chưa đủ dữ liệu để phân bổ cước chung.');
      return;
    }

    setSaving(true);
    const supabase = createClient();
    await runWithRetry(() =>
      supabase
        .from('consolidated_shipments')
        .update({ allocation_method: method })
        .eq('id', ship.id)
    );

    for (const row of alloc.allocations) {
      await runWithRetry(() =>
        supabase
          .from('consolidated_shipment_items')
          .update({ allocated_freight_amount: row.allocatedFreightAmount })
          .eq('id', row.itemId)
      );
    }

    setSaving(false);
    setInfo('Đã phân bổ cước chung khớp tổng cho từng xưởng/đợt.');
    onChanged();
  }

  async function handleDeleteShipment(shipId: string) {
    setErr(null);
    const supabase = createClient();
    const { error } = await runWithRetry(() =>
      supabase.from('consolidated_shipments').delete().eq('id', shipId)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
        <h2 className="flex items-center gap-2 text-base font-bold text-[#0B1321] sm:text-lg">
          <Boxes size={18} className="text-[#0B47CF]" />
          <span>Gom nhiều xưởng &amp; chia cước chung</span>
          <TermHelpTip
            term="Chuyến gom nhiều xưởng"
            meaning="Dùng khi nhiều xưởng hoặc nhiều đợt đi chung một xe/bao hàng. Bạn chọn cách chia cước theo cân nặng, giá trị hàng hoặc số kiện (hệ thống không tự mặc định)."
          />
        </h2>
        <span className="badge bg-[#ECF3FE] text-[#0B47CF]">
          {shipments.length} chuyến gom
        </span>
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

      {/* Tạo chuyến gom mới — Clean 2-Column Form */}
      <form
        onSubmit={handleCreateConsolidatedShipment}
        className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Tên chuyến gom *</label>
            <input
              className="input bg-white text-xs sm:text-sm"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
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
            <label className="label">Tổng cước chung (VNĐ)</label>
            <MoneyInput
              className="input num bg-white text-xs sm:text-sm"
              value={totalSharedFreight}
              onValueChange={(val) => setTotalSharedFreight(val)}
            />
          </div>
          <div>
            <label className="label flex items-center">
              <span>Cách phân bổ cước</span>
              <TermHelpTip
                term="Cách phân bổ cước"
                meaning="Chọn chia tiền cước chung theo cân nặng (kg), theo giá trị hàng hoặc theo số kiện. Để trống nếu chưa quyết định."
              />
            </label>
            <select
              className="input bg-white text-xs sm:text-sm"
              value={allocationMethod}
              onChange={(e) =>
                setAllocationMethod(e.target.value as '' | ConsolidatedAllocationMethod)
              }
            >
              <option value="">Chưa chọn cách phân bổ</option>
              <option value="by_weight">{ALLOCATION_METHOD_LABELS.by_weight}</option>
              <option value="by_value">{ALLOCATION_METHOD_LABELS.by_value}</option>
              <option value="by_package">{ALLOCATION_METHOD_LABELS.by_package}</option>
            </select>
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary px-4 py-2 text-xs">
            <Plus size={14} /> Tạo chuyến gom
          </button>
        </div>
      </form>

      {shipments.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-[#DCE6F5] py-6 text-center text-xs text-[#64748B]">
          Chưa có chuyến gom nào
        </div>
      ) : (
        <div className="space-y-4">
          {shipments.map((ship) => {
            const shipItems = items.filter((i) => i.consolidated_shipment_id === ship.id);
            const selectedBatchId = memberBatchByShip[ship.id] ?? '';
            const batchQuotes = quotes.filter((q) => q.batch_id === selectedBatchId);

            return (
              <div
                key={ship.id}
                className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-white p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#0F172A]">{ship.title}</div>
                    <div className="text-[11px] text-[#475569]">
                      Hãng: {ship.carrier_name ?? 'Chưa ghi'} · Tổng cước chung:{' '}
                      <strong className="text-[#0B47CF]">
                        {ship.total_shared_freight_amount !== null
                          ? formatVND(Number(ship.total_shared_freight_amount))
                          : 'Chưa nhập'}
                      </strong>{' '}
                      · Cách phân bổ:{' '}
                      <strong>
                        {ship.allocation_method
                          ? ALLOCATION_METHOD_LABELS[ship.allocation_method]
                          : 'Chưa chọn'}
                      </strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Chọn cách phân bổ cho chuyến"
                      className="input max-w-[210px] text-xs"
                      value={ship.allocation_method ?? ''}
                      onChange={(e) => {
                        const val = e.target.value as '' | ConsolidatedAllocationMethod;
                        handleRunAllocation(ship, val || null);
                      }}
                    >
                      <option value="">-- Tự chọn cách phân bổ --</option>
                      <option value="by_weight">{ALLOCATION_METHOD_LABELS.by_weight}</option>
                      <option value="by_value">{ALLOCATION_METHOD_LABELS.by_value}</option>
                      <option value="by_package">{ALLOCATION_METHOD_LABELS.by_package}</option>
                    </select>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleRunAllocation(ship, ship.allocation_method)}
                      className="btn-ghost px-3 py-1 text-xs text-[#0B47CF]"
                    >
                      <Split size={13} /> Phân bổ lại
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteShipment(ship.id)}
                      className="rounded-lg p-1.5 text-[#A4202E] hover:bg-[#FDECEE]"
                      title="Xóa chuyến gom"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Danh sách thành viên */}
                {shipItems.length > 0 && (
                  <div className="space-y-1.5">
                    {shipItems.map((it) => {
                      const bTitle =
                        batches.find((b) => b.id === it.batch_id)?.title ?? it.batch_id.slice(0, 8);
                      return (
                        <div
                          key={it.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8FAFF] px-3 py-2 text-[11px]"
                        >
                          <span>
                            <strong>{bTitle}</strong>
                            {it.supplier_name ? ` (${it.supplier_name})` : ''} · Cân:{' '}
                            {it.weight_kg ?? 'Trống'} kg · Giá trị:{' '}
                            {it.goods_value !== null ? formatVND(Number(it.goods_value)) : 'Trống'} ·{' '}
                            Kiện: {it.package_count ?? 'Trống'}
                          </span>
                          <span className="font-mono font-bold text-[#1E8E3E]">
                            Cước phân bổ:{' '}
                            {it.allocated_freight_amount !== null
                              ? formatVND(Number(it.allocated_freight_amount))
                              : 'Chưa phân bổ'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Form gắn thành viên vào chuyến gom */}
                <div className="grid gap-2 sm:grid-cols-6">
                  <select
                    className="input text-xs"
                    value={selectedBatchId}
                    onChange={(e) =>
                      setMemberBatchByShip((p) => ({ ...p, [ship.id]: e.target.value }))
                    }
                  >
                    <option value="">Chọn đợt nhập...</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                  <select
                    className="input text-xs"
                    value={memberQuoteByShip[ship.id] ?? ''}
                    onChange={(e) =>
                      setMemberQuoteByShip((p) => ({ ...p, [ship.id]: e.target.value }))
                    }
                  >
                    <option value="">Chọn xưởng (tùy chọn)</option>
                    {batchQuotes.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.supplier_name}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input text-xs"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Cân nặng (kg)"
                    value={memberWeightByShip[ship.id] ?? ''}
                    onChange={(e) =>
                      setMemberWeightByShip((p) => ({ ...p, [ship.id]: e.target.value }))
                    }
                  />
                  <MoneyInput
                    className="input num text-xs"
                    placeholder="Giá trị hàng"
                    value={memberValueByShip[ship.id] ?? ''}
                    onValueChange={(val) =>
                      setMemberValueByShip((p) => ({ ...p, [ship.id]: val }))
                    }
                  />
                  <input
                    className="input text-xs"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="Số kiện"
                    value={memberPackagesByShip[ship.id] ?? ''}
                    onChange={(e) =>
                      setMemberPackagesByShip((p) => ({ ...p, [ship.id]: e.target.value }))
                    }
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleAddMember(ship.id)}
                    className="btn-ghost bg-[#F5F8FE] px-3 py-1.5 text-xs"
                  >
                    <Plus size={13} /> Gắn xưởng
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
