'use client';

import { useState } from 'react';
import Image from 'next/image';
import { CheckCircle2, Sliders } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  evaluateBatchQuotes,
  formatVND,
  getCounterpartyQuestionTemplates,
  type BatchConstraints,
  type CounterpartyRole,
  type QuoteEvaluationResult,
  type QuoteInput,
} from '@/lib/economics-engine';
import { IMAGES } from '@/lib/images';
import { toInput } from '@/lib/quote-mapper';
import type { Quote } from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import SupplierQuestionsChecklist from '@/components/quotes/SupplierQuestionsChecklist';

interface Overrides {
  deposit_percent: number | null;
  shipping_fee: number | null;
  unit_price: number | null;
  moq: number | null;
}

const n = (v: string): number | null => {
  const x = parseLocaleNumber(v);
  return x !== null && x >= 0 ? x : null;
};

const s = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

function Card({
  r,
  q,
  constraints,
  onSaved,
}: {
  r: QuoteEvaluationResult;
  q: Quote;
  constraints: BatchConstraints;
  onSaved: () => void;
}) {
  const saved = (q.what_if_overrides ?? {}) as Partial<Overrides>;
  const [dep, setDep] = useState(s(saved.deposit_percent));
  const [ship, setShip] = useState(s(saved.shipping_fee));
  const [price, setPrice] = useState(s(saved.unit_price));
  const [moq, setMoq] = useState(s(saved.moq));
  const [note, setNote] = useState<string | null>(null);
  const [counterparty, setCounterparty] = useState<CounterpartyRole>('supplier');
  const [appendTrigger, setAppendTrigger] = useState<{ id: number; text: string } | null>(null);

  const ov: Overrides = {
    deposit_percent: n(dep),
    shipping_fee: n(ship),
    unit_price: n(price),
    moq: n(moq),
  };
  const hasOv = Object.values(ov).some((v) => v !== null);
  const base = toInput(q);
  const test: QuoteInput = {
    ...base,
    unitPrice: ov.unit_price ?? base.unitPrice,
    priceTiers: ov.unit_price !== null ? [] : base.priceTiers,
    moq: ov.moq ?? base.moq,
    shippingStatus: ov.shipping_fee !== null ? 'confirmed' : base.shippingStatus,
    shippingFee: ov.shipping_fee ?? base.shippingFee,
    depositPercent: ov.deposit_percent ?? base.depositPercent,
    depositBase: ov.deposit_percent !== null && base.depositBase === 'unconfirmed' ? 'goods_only' : base.depositBase,
  };
  const orig = evaluateBatchQuotes(constraints, [base])[0];
  const alt = evaluateBatchQuotes(constraints, [test])[0];
  const money = (v: number | null) => (v === null ? 'Chưa đủ dữ liệu' : formatVND(v));
  const pct = (v: number | null) => (v === null ? 'Chưa đủ dữ liệu' : `${v.toFixed(1)}%`);

  const rows: [string, string, string][] = [
    ['Giá vốn thực tế / SP', money(orig.landedCostPerUnit), money(alt.landedCostPerUnit)],
    ['Tiền đặt cọc', money(orig.depositAmount), money(alt.depositAmount)],
    ['Biên lãi gộp', pct(orig.estimatedGrossMarginPercent), pct(alt.estimatedGrossMarginPercent)],
    [
      'Hòa vốn cọc',
      orig.depositBreakevenUnits === null ? 'Chưa đủ dữ liệu' : `${orig.depositBreakevenUnits} SP`,
      alt.depositBreakevenUnits === null ? 'Chưa đủ dữ liệu' : `${alt.depositBreakevenUnits} SP`,
    ],
    [
      'Ngân sách cọc',
      orig.depositBudgetExceeded ? 'Vượt hạn mức' : 'Trong hạn mức',
      alt.depositBudgetExceeded ? 'Vượt hạn mức' : 'Trong hạn mức',
    ],
  ];

  const targets: string[] = [];
  if (ov.deposit_percent !== null) targets.push(`cọc ${ov.deposit_percent}% trên tiền hàng`);
  if (ov.shipping_fee !== null) targets.push(`phí giao ${formatVND(ov.shipping_fee)}`);
  if (ov.unit_price !== null) targets.push(`đơn giá ${formatVND(ov.unit_price)}`);
  if (ov.moq !== null) targets.push(`MOQ ${ov.moq}`);
  const targetLine = targets.length ? `Mục tiêu của bên mình: ${targets.join(', ')}.` : '';

  async function createSideBySideOption() {
    if (!hasOv) return;
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await runWithRetry(() =>
      supabase.from('supplier_quotes').insert({
        user_id: user.id,
        batch_id: q.batch_id,
        doc_type: q.doc_type ?? 'supplier_quote',
        supplier_name: `${q.supplier_name} (Phương án đàm phán)`,
        supplier_contact: q.supplier_contact,
        source_type: 'manual',
        raw_source_text: q.raw_source_text,
        pii_masked_before_ai: true,
        quoted_item_name: q.quoted_item_name,
        quoted_unit: q.quoted_unit,
        conversion_factor: q.conversion_factor ?? null,
        currency: q.currency ?? 'VND',
        fx_rate: q.fx_rate ?? null,
        fx_rate_date: q.fx_rate_date ?? null,
        fx_rate_source: q.fx_rate_source ?? null,
        unit_price: ov.unit_price ?? q.unit_price,
        moq: ov.moq ?? q.moq,
        price_tiers: ov.unit_price !== null ? [] : q.price_tiers,
        shipping_status: ov.shipping_fee !== null ? 'confirmed' : q.shipping_status,
        shipping_fee: ov.shipping_fee ?? q.shipping_fee,
        vat_status: q.vat_status,
        vat_percent: q.vat_percent,
        deposit_percent: ov.deposit_percent ?? q.deposit_percent,
        deposit_base:
          ov.deposit_percent !== null && q.deposit_base === 'unconfirmed'
            ? 'goods_only'
            : q.deposit_base,
        deposit_variants: q.deposit_variants ?? [],
        estimated_delivery_date: q.estimated_delivery_date,
        lead_time_days: q.lead_time_days,
        delivery_status: q.delivery_status,
        quote_valid_until: q.quote_valid_until,
        ai_ambiguities: q.ai_ambiguities,
        commercial_risk_flags: q.commercial_risk_flags,
        user_notes: 'Tạo từ phương án gốc để so sánh cạnh nhau (số gốc giữ nguyên).',
        is_reviewed_by_user: false,
      })
    );
    setNote(
      error
        ? formatDbError(error)
        : 'Đã tạo phương án mới cạnh phương án gốc trên bảng đối chiếu (số gốc giữ nguyên).'
    );
    if (!error) onSaved();
  }

  async function saveWhatIf(clear: boolean) {
    const { error } = await runWithRetry(() =>
      createClient()
        .from('supplier_quotes')
        .update({ what_if_overrides: clear ? null : ov })
        .eq('id', q.id)
    );
    if (clear) {
      setDep('');
      setShip('');
      setPrice('');
      setMoq('');
    }
    setNote(error ? formatDbError(error) : clear ? 'Đã xóa bản thử.' : 'Đã lưu bản thử, số liệu gốc giữ nguyên.');
    if (!error) onSaved();
  }

  return (
    <div className="card space-y-4 bg-white p-5">
      <div className="flex items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3">
        <div className="text-base font-bold text-[#0B1321]">{r.supplierName}</div>
        {q.what_if_overrides && (
          <span className="badge-brand">
            <CheckCircle2 size={13} /> Đã lưu phương án thử
          </span>
        )}
      </div>

      {/* What-if Inputs */}
      <div className="space-y-2.5 rounded-[16px] border border-[#DCE6F5] bg-[#F5F8FE] p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1321]">
          <Sliders size={15} className="text-[#0B47CF]" /> Thử điều khoản (What-if)
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label">Cọc (%)</label>
            <input
              className="input num"
              type="number"
              min={0}
              max={100}
              placeholder="Nhập tỷ lệ cọc thử"
              value={dep}
              onChange={(e) => setDep(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Phí giao (VNĐ)</label>
            <MoneyInput
              className="input num"
              placeholder="Nhập phí giao thử"
              value={ship}
              onValueChange={(val) => setShip(val)}
            />
          </div>
          <div>
            <label className="label">Đơn giá (VNĐ)</label>
            <MoneyInput
              className="input num"
              placeholder="Nhập đơn giá thử"
              value={price}
              onValueChange={(val) => setPrice(val)}
            />
          </div>
          <div>
            <label className="label">MOQ</label>
            <input
              className="input num"
              type="number"
              min={1}
              placeholder="Nhập MOQ thử"
              value={moq}
              onChange={(e) => setMoq(e.target.value)}
            />
          </div>
        </div>
        <p className="text-xs text-[#475569]">
          Nếu xưởng chưa rõ cơ sở cọc, phương án thử giả định cọc tính trên tiền hàng.
        </p>
      </div>

      {/* Empty What-if visual OR Live Side-by-Side Comparison Table (no bg image behind data) */}
      {!hasOv && !q.what_if_overrides ? (
        <div className="flex flex-col items-center gap-4 rounded-[20px] border border-[#DCE6F5] bg-[#F5F8FE] p-4 sm:flex-row">
          <div className="w-36 shrink-0 overflow-hidden rounded-[16px] border border-[#DCE6F5] bg-[#ECF3FE]">
            <Image
              src={IMAGES.features.thuPhuongAn.src}
              alt={IMAGES.features.thuPhuongAn.alt}
              width={IMAGES.features.thuPhuongAn.width}
              height={IMAGES.features.thuPhuongAn.height}
              quality={80}
              sizes="144px"
              className="h-auto w-full object-cover"
            />
          </div>
          <div className="space-y-1 text-center sm:text-left">
            <div className="text-sm font-bold text-[#0B1321]">Chưa nhập thông số thử đàm phán</div>
            <p className="text-xs leading-relaxed text-[#475569]">
              Nhập mức giá, cọc hoặc phí ship mong muốn để xem giá vốn thay đổi ra sao.
            </p>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#DCE6F5] text-left text-xs text-[#475569]">
                <th className="py-2 font-semibold">Chỉ số</th>
                <th className="py-2 text-right font-semibold">Báo giá gốc</th>
                <th className="py-2 text-right font-bold text-[#0B47CF]">Phương án thử</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, a, b]) => (
                <tr key={k} className="border-t border-[#DCE6F5]">
                  <td className="py-2 text-[#475569]">{k}</td>
                  <td className="num py-2 text-right text-[#0B1321]">{a}</td>
                  <td className={`num py-2 text-right ${hasOv && a !== b ? 'text-[#0B47CF]' : 'text-[#64748B]'}`}>
                    {hasOv ? b : 'Chưa nhập'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-primary text-xs"
          disabled={!hasOv}
          onClick={createSideBySideOption}
        >
          Tạo phương án mới để so cạnh nhau
        </button>
        <button type="button" className="btn-ghost text-xs" disabled={!hasOv} onClick={() => saveWhatIf(false)}>
          Lưu phương án thử
        </button>
        <button
          type="button"
          className="btn-ghost text-xs"
          disabled={!q.what_if_overrides && !hasOv}
          onClick={() => saveWhatIf(true)}
        >
          Xóa phương án thử
        </button>
        {note && <span className="text-xs font-semibold text-[#15803D]">{note}</span>}
      </div>

      {/* Shared Compact Checklist + Draft 1 Message (Sao chép, không tự gửi) */}
      <SupplierQuestionsChecklist
        supplierName={r.supplierName}
        defaultLanguage={q.source_language}
        counterparty={counterparty}
        quantity={r.effectiveQuantity}
        unitLabel={constraints.unitLabel}
        ambiguities={q.ai_ambiguities}
        riskFlags={q.commercial_risk_flags}
        extraQuestions={r.negotiationQuestions}
        targetLine={targetLine}
        alwaysShowDraft
        externalAppendTrigger={appendTrigger}
        headerExtra={
          <select
            aria-label="Chọn bên nhận tin"
            className="input h-8 w-auto py-1 text-xs"
            value={counterparty}
            onChange={(e) => setCounterparty(e.target.value as CounterpartyRole)}
          >
            <option value="supplier">Xưởng hoặc nhà cung cấp</option>
            <option value="carrier">Hãng vận chuyển</option>
            <option value="buying_agent">Bên mua hộ</option>
          </select>
        }
        footerExtra={
          <div className="space-y-2 border-t border-[#DCE6F5] bg-white px-3.5 py-2.5 text-xs">
            <div className="font-bold text-[#0B1321]">
              Bộ câu hỏi mẫu dành riêng cho{' '}
              {counterparty === 'carrier'
                ? 'Hãng vận chuyển'
                : counterparty === 'buying_agent'
                  ? 'Bên mua hộ'
                  : 'Xưởng / NCC'}{' '}
              (chỉ Sao chép để tự gửi):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {getCounterpartyQuestionTemplates(counterparty).map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    const joined = tpl.questions.map((line, i) => `${i + 1}. ${line}`).join('\n');
                    setAppendTrigger({
                      id: Date.now(),
                      text: `[${tpl.title}]\n${joined}`,
                    });
                  }}
                  className="rounded-lg border border-[#DCE6F5] bg-[#F5F8FE] px-2.5 py-1 text-[11px] font-semibold text-[#0B47CF] hover:bg-[#ECF3FE]"
                >
                  + Chèn: {tpl.title}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#64748B]">
              {getCounterpartyQuestionTemplates(counterparty)[0]?.legalDisclaimer}
            </p>
          </div>
        }
      />
    </div>
  );
}

export default function NegotiationCopilot({
  results,
  quotes,
  constraints,
  onSaved,
}: {
  results: QuoteEvaluationResult[];
  quotes: Quote[];
  constraints: BatchConstraints;
  onSaved: () => void;
}) {
  if (results.length === 0) return null;
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[#0B1321]">Thử thương lượng và soạn tin nhắn</h2>
        <p className="text-xs text-[#475569]">
          Thử đổi điều khoản mà không sửa số gốc, kèm mẫu tin nhắn hỏi xưởng.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {results.map((r) => {
          const q = quotes.find((x) => x.id === r.quoteId);
          return q ? <Card key={r.quoteId} r={r} q={q} constraints={constraints} onSaved={onSaved} /> : null;
        })}
      </div>
    </section>
  );
}
