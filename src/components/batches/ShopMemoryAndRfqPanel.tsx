'use client';

import { useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  buildStageRfqMessage,
  filterReusableShopMemories,
  getMarketDocumentChecklist,
  type RfqLanguage,
  type RfqStage,
} from '@/lib/shop-memory';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type {
  Batch,
  FreightRateLine,
  Quote,
  ShopMemoryKind,
  ShopMemoryRecord,
} from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';

const STAGE_LABELS: Record<RfqStage, string> = {
  factory: 'Chặng 1: xưởng sản xuất',
  consolidation_hub: 'Chặng 2: kho gom',
  customs_freight: 'Chặng 3: vận chuyển chính và thông quan',
  shop_delivery: 'Chặng 4: giao về kho shop',
};

const MEMORY_KIND_LABELS: Record<ShopMemoryKind, string> = {
  freight_template: 'Mẫu biểu cước theo tuyến',
  glossary_term: 'Thuật ngữ ngành đã duyệt',
  supplier_question_template: 'Mẫu câu hỏi NCC',
  market_checklist_note: 'Ghi chú hồ sơ thị trường',
};

export default function ShopMemoryAndRfqPanel({
  batch,
  quotes,
  freightLines,
  memories,
  onChanged,
}: {
  batch: Batch;
  quotes: Quote[];
  freightLines: FreightRateLine[];
  memories: ShopMemoryRecord[];
  onChanged: () => void;
}) {
  const [rfqStage, setRfqStage] = useState<RfqStage>('factory');
  const [rfqLang, setRfqLang] = useState<RfqLanguage>('vi');
  const [rfqNotes, setRfqNotes] = useState('');
  const [copiedRfq, setCopiedRfq] = useState(false);

  const [memKind, setMemKind] = useState<ShopMemoryKind>('supplier_question_template');
  const [memTitle, setMemTitle] = useState('');
  const [memSupplier, setMemSupplier] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memSourceRef, setMemSourceRef] = useState('');

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const checklist = useMemo(
    () =>
      getMarketDocumentChecklist({
        originCountryCode: batch.origin_country_code ?? null,
      }),
    [batch.origin_country_code]
  );

  const rfqDraft = useMemo(
    () =>
      buildStageRfqMessage({
        stage: rfqStage,
        language: rfqLang,
        productName: batch.product_name,
        quantity: batch.target_quantity,
        unitLabel: batch.unit_label,
        originCountryCode: batch.origin_country_code ?? null,
        destinationWarehouse: batch.destination_warehouse ?? null,
        customNotes: rfqNotes || null,
      }),
    [rfqStage, rfqLang, batch, rfqNotes]
  );

  const matchedMemories = useMemo(() => {
    const supNames = quotes.map((q) => q.supplier_name).join(' ');
    return filterReusableShopMemories({
      memories,
      supplierName: supNames || null,
      originCountryCode: batch.origin_country_code ?? null,
    });
  }, [memories, quotes, batch.origin_country_code]);

  async function handleSaveMemory(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (!memTitle.trim() || !memContent.trim()) {
      setErr('Nhập tiêu đề và nội dung trước khi lưu (tự che SĐT, email, số tài khoản).');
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
      supabase.from('shop_memories').insert({
        user_id: user.id,
        memory_kind: memKind,
        supplier_name: memSupplier.trim()
          ? sanitizeTextForStorage(memSupplier.trim())
          : null,
        origin_country_code: batch.origin_country_code ?? null,
        title: sanitizeTextForStorage(memTitle.trim()) ?? memTitle.trim(),
        payload: {
          note: sanitizeTextForStorage(memContent.trim()),
        },
        confirmed_by_user: true,
        source_ref: memSourceRef.trim()
          ? sanitizeTextForStorage(memSourceRef.trim())
          : null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setMemTitle('');
    setMemSupplier('');
    setMemContent('');
    setMemSourceRef('');
    setMsg('Đã lưu vào bộ nhớ của shop.');
    onChanged();
  }

  async function handleSaveFreightTemplateMemory(line: FreightRateLine) {
    setErr(null);
    setMsg(null);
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
      supabase.from('shop_memories').insert({
        user_id: user.id,
        memory_kind: 'freight_template',
        supplier_name: line.carrier_name,
        origin_country_code: batch.origin_country_code ?? null,
        title: `Biểu cước ${line.carrier_name} → ${line.destination}`,
        payload: {
          carrier_name: line.carrier_name,
          destination: line.destination,
          tier_basis: line.tier_basis,
          min_value: line.min_value,
          max_value: line.max_value,
          boundary_rule: line.boundary_rule,
          charge_method: line.charge_method,
          volumetric_divisor: line.volumetric_divisor,
          unit_rate: line.unit_rate,
          currency: line.currency,
        },
        confirmed_by_user: true,
        source_ref: line.source_ref ?? `Lưu từ đợt ${batch.title}`,
      })
    );
    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    setMsg(`Đã lưu biểu cước ${line.carrier_name} vào bộ nhớ shop.`);
    onChanged();
  }

  async function handleApplyFreightMemoryToBatch(mem: ShopMemoryRecord) {
    const p = mem.payload;
    if (typeof p.carrier_name !== 'string' || typeof p.destination !== 'string') return;
    setErr(null);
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
      supabase.from('freight_rate_lines').insert({
        user_id: user.id,
        batch_id: batch.id,
        carrier_name: p.carrier_name,
        destination: p.destination,
        tier_basis: p.tier_basis ?? 'actual_weight',
        min_value: Number(p.min_value ?? 0),
        max_value: p.max_value !== null && p.max_value !== undefined ? Number(p.max_value) : null,
        boundary_rule: p.boundary_rule ?? 'unspecified',
        charge_method: p.charge_method ?? 'unknown',
        volumetric_divisor:
          p.volumetric_divisor !== null && p.volumetric_divisor !== undefined
            ? Number(p.volumetric_divisor)
            : null,
        unit_rate:
          p.unit_rate !== null && p.unit_rate !== undefined ? Number(p.unit_rate) : null,
        currency: typeof p.currency === 'string' ? p.currency : 'VND',
        is_from_price: false,
        status: 'unconfirmed',
        source_ref: `Lấy từ bộ nhớ shop (${mem.title}), cần xác nhận lại`,
      })
    );
    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    setMsg(`Đã nạp mẫu "${mem.title}" vào biểu cước đợt (ở trạng thái chờ xác nhận hiệu lực).`);
    onChanged();
  }

  async function handleDeleteMemory(memId: string) {
    const supabase = createClient();
    await runWithRetry(() => supabase.from('shop_memories').delete().eq('id', memId));
    onChanged();
  }

  return (
    <section className="card space-y-5 p-5 sm:p-6 text-xs">
      <div className="border-b border-[#DCE6F5] pb-3.5">
        <h2 className="flex items-center gap-2 text-base font-bold text-[#0B1321]">
          <BookMarked size={18} className="text-[#0B47CF]" /> Bộ nhớ shop, hồ sơ
          hồ sơ thị trường &amp; RFQ theo chặng
        </h2>
        <p className="mt-1 text-xs text-[#475569]">
          Dữ liệu bộ nhớ chỉ lưu riêng trong tài khoản của bạn để tái sử dụng bảng cước/câu hỏi cho
          lô sau, không dùng để huấn luyện AI.
        </p>
      </div>

      {err && <div className="rounded-lg bg-[#FDECEE] p-3 font-semibold text-[#A4202E]">{err}</div>}
      {msg && (
        <div className="flex items-center gap-1.5 rounded-lg bg-[#E8F5EC] p-3 font-semibold text-[#1E8E3E]">
          <CheckCircle2 size={14} /> {msg}
        </div>
      )}

      {/* 1. Mẫu hỏi hồ sơ theo thị trường */}
      <div className="space-y-2 rounded-[12px] border border-[#DCE6F5] bg-[#F8FAFF] p-4">
        <div className="flex items-center gap-1.5 font-bold text-[#0F172A]">
          <FileCheck2 size={15} className="text-[#0B47CF]" /> {checklist.marketLabel}
        </div>
        <p className="text-[11px] text-[#8A5A00]">{checklist.legalDisclaimer}</p>
        <ul className="list-disc space-y-1.5 pl-4 text-[#0F172A]">
          {checklist.questions.map((q) => (
            <li key={q.key}>
              <span className="font-semibold">{q.prompt}</span>{' '}
              <span className="text-[#475569]">({q.answerPlaceholder})</span>
            </li>
          ))}
        </ul>
      </div>

      {/* 2. Yêu cầu báo giá theo chặng (RFQ copy-only) */}
      <div className="space-y-2 rounded-[12px] border border-[#DCE6F5] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-bold text-[#0F172A]">
            <Send size={14} className="text-[#0B47CF]" /> Soạn yêu cầu báo giá theo chặng (bạn tự
            kiểm &amp; gửi)
          </span>
          <div className="flex flex-wrap gap-2">
            <select
              className="input w-auto text-xs"
              value={rfqStage}
              onChange={(e) => setRfqStage(e.target.value as RfqStage)}
            >
              {Object.entries(STAGE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
            <select
              className="input w-auto text-xs"
              value={rfqLang}
              onChange={(e) => setRfqLang(e.target.value as RfqLanguage)}
            >
              <option value="vi">Tiếng Việt</option>
              <option value="en">Tiếng Anh</option>
              <option value="zh">Tiếng Trung</option>
            </select>
          </div>
        </div>
        <input
          className="input text-xs"
          placeholder="Ghi chú thêm cho chặng này (tự che SĐT/STK)"
          value={rfqNotes}
          onChange={(e) => setRfqNotes(e.target.value)}
        />
        <div className="rounded-[10px] bg-[#F5F8FE] p-3">
          <p className="whitespace-pre-wrap leading-relaxed text-[#0F172A]">{rfqDraft.message}</p>
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(rfqDraft.message);
                setCopiedRfq(true);
                setTimeout(() => setCopiedRfq(false), 2000);
              }}
              className="btn-ghost bg-white px-3 py-1 text-[11px]"
            >
              {copiedRfq ? <Check size={13} /> : <Copy size={13} />}
              {copiedRfq ? 'Đã chép nội dung' : 'Sao chép RFQ'}
            </button>
          </div>
        </div>
      </div>

      {/* 3. Bộ nhớ theo shop (AI 12) */}
      <div className="space-y-3 rounded-[12px] border border-[#DCE6F5] bg-[#F8FAFF] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-[#0F172A]">
            Bộ nhớ đã lưu của shop ({memories.length} mục, khớp đợt này: {matchedMemories.items.length})
          </span>
          {freightLines.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveFreightTemplateMemory(freightLines[0])}
              className="btn-ghost bg-white px-2.5 py-1 text-[11px] text-[#0B47CF]"
            >
              + Lưu biểu cước {freightLines[0].carrier_name} vào bộ nhớ
            </button>
          )}
        </div>

        <form onSubmit={handleSaveMemory} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <select
            className="input"
            value={memKind}
            onChange={(e) => setMemKind(e.target.value as ShopMemoryKind)}
          >
            {Object.entries(MEMORY_KIND_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <input
            className="input"
            placeholder="Tiêu đề mẫu nhớ *"
            value={memTitle}
            onChange={(e) => setMemTitle(e.target.value)}
          />
          <input
            className="input"
            placeholder="Tên xưởng hoặc nhà vận chuyển"
            value={memSupplier}
            onChange={(e) => setMemSupplier(e.target.value)}
          />
          <input
            className="input"
            placeholder="Nội dung ghi nhớ / câu hỏi *"
            value={memContent}
            onChange={(e) => setMemContent(e.target.value)}
          />
          <button type="submit" disabled={saving} className="btn-primary px-3 py-1.5 text-xs">
            <Plus size={13} /> Lưu bộ nhớ
          </button>
        </form>

        {memories.length > 0 && (
          <div className="space-y-1.5">
            {memories.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DCE6F5] bg-white px-3 py-2"
              >
                <div>
                  <span className="font-bold text-[#0F172A]">{m.title}</span>{' '}
                  <span className="badge bg-[#F5F8FE] text-[#475569]">
                    {MEMORY_KIND_LABELS[m.memory_kind]}
                  </span>
                  {m.supplier_name && <span className="text-[#475569]"> · {m.supplier_name}</span>}
                  {typeof m.payload.note === 'string' && (
                    <div className="mt-0.5 text-[11px] text-[#475569]">{m.payload.note}</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {m.memory_kind === 'freight_template' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleApplyFreightMemoryToBatch(m)}
                      className="btn-ghost px-2.5 py-1 text-[11px] text-[#0B47CF]"
                    >
                      Áp dụng biểu cước mẫu vào đợt
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteMemory(m.id)}
                    className="rounded p-1 text-[#A4202E] hover:bg-[#FDECEE]"
                    title="Xóa khỏi bộ nhớ shop"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
