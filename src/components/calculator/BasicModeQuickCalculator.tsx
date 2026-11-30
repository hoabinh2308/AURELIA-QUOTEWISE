'use client';

import { useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, Loader2, Sparkles } from 'lucide-react';
import { evaluateBasicQuickCalculator, formatVND } from '@/lib/economics-engine';
import type { ValidatedNlQuickResult } from '@/lib/ai/nl-parser';
import TermHelpTip from '@/components/ui/TermHelpTip';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';

const parseOpt = (v: string): number | null => parseLocaleNumber(v);

export default function BasicModeQuickCalculator({
  onAdvancedOpened,
}: {
  onAdvancedOpened?: () => void;
}) {
  const [unitImportPrice, setUnitImportPrice] = useState('');
  const [quantity, setQuantity] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [platformFeePercent, setPlatformFeePercent] = useState('');
  const [targetProfit, setTargetProfit] = useState('');
  const [availableCapital, setAvailableCapital] = useState('');

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [shippingFee, setShippingFee] = useState('');
  const [platformFeeAmount, setPlatformFeeAmount] = useState('');
  const [otherSellingCosts, setOtherSellingCosts] = useState('');
  const [bulkQuantity, setBulkQuantity] = useState('');
  const [bulkUnitPrice, setBulkUnitPrice] = useState('');
  const [nlSentence, setNlSentence] = useState('');
  const [nlBusy, setNlBusy] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);
  const [nlMissingFields, setNlMissingFields] = useState<string[]>([]);

  const clearMissing = (field: string) =>
    setNlMissingFields((prev) => (prev.includes(field) ? prev.filter((k) => k !== field) : prev));
  const missingCls = (field: string) =>
    nlMissingFields.includes(field) ? 'border-[#DC2626] bg-[#FEF2F2] focus:border-[#DC2626]' : '';

  async function applyNaturalLanguage() {
    if (!nlSentence.trim() || nlBusy) return;
    setNlBusy(true);
    setNlError(null);
    setNlMissingFields([]);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'parse_nl',
          sentence: nlSentence,
        }),
      });
      const json = await res.json();
      if (json.parsed) {
        const parsed = json.parsed as ValidatedNlQuickResult;
        const p = parsed.params;
        const nextUnitImport = p.unitImportPrice !== null ? String(p.unitImportPrice) : unitImportPrice;
        const nextQty = p.quantity !== null ? String(p.quantity) : quantity;
        const nextSell = p.sellingPrice !== null ? String(p.sellingPrice) : sellingPrice;
        const nextFeePct = p.platformFeePercent !== null ? String(p.platformFeePercent) : platformFeePercent;
        const nextFeeAmt = p.platformFeeAmount !== null ? String(p.platformFeeAmount) : platformFeeAmount;
        const nextShip = p.shippingFee !== null ? String(p.shippingFee) : shippingFee;
        const nextOther = p.otherSellingCostsPerUnit !== null ? String(p.otherSellingCostsPerUnit) : otherSellingCosts;
        const nextProfit = p.targetProfitPerUnit !== null ? String(p.targetProfitPerUnit) : targetProfit;
        const nextCapital = p.availableCapital !== null ? String(p.availableCapital) : availableCapital;

        if (p.unitImportPrice !== null) setUnitImportPrice(nextUnitImport);
        if (p.quantity !== null) setQuantity(nextQty);
        if (p.sellingPrice !== null) setSellingPrice(nextSell);
        if (p.platformFeePercent !== null) setPlatformFeePercent(nextFeePct);
        if (p.platformFeeAmount !== null) {
          setPlatformFeeAmount(nextFeeAmt);
          setShowAdvanced(true);
        }
        if (p.shippingFee !== null) {
          setShippingFee(nextShip);
          setShowAdvanced(true);
        }
        if (p.otherSellingCostsPerUnit !== null) {
          setOtherSellingCosts(nextOther);
          setShowAdvanced(true);
        }
        if (p.targetProfitPerUnit !== null) setTargetProfit(nextProfit);
        if (p.availableCapital !== null) setAvailableCapital(nextCapital);

        const missing: string[] = [];
        if (!nextUnitImport.trim()) missing.push('unitImportPrice');
        if (!nextQty.trim()) missing.push('quantity');
        if (!nextSell.trim()) missing.push('sellingPrice');
        if (!nextFeePct.trim() && !nextFeeAmt.trim()) missing.push('platformFeePercent');
        if (!nextProfit.trim()) missing.push('targetProfit');
        if (!nextShip.trim()) {
          missing.push('shippingFee');
          setShowAdvanced(true);
        }
        setNlMissingFields(missing);
      } else {
        setNlError(json.error ?? 'AI chưa đọc được, bạn điền trực tiếp vào các ô.');
      }
    } catch {
      setNlError('Không kết nối được AI, bạn điền trực tiếp vào các ô.');
    }
    setNlBusy(false);
  }

  const calc = evaluateBasicQuickCalculator({
    unitImportPrice: parseOpt(unitImportPrice),
    quantity: parseOpt(quantity),
    shippingFee: parseOpt(shippingFee),
    sellingPrice: parseOpt(sellingPrice),
    platformFeePercent: parseOpt(platformFeePercent),
    platformFeeAmount: parseOpt(platformFeeAmount),
    otherSellingCostsPerUnit: parseOpt(otherSellingCosts),
    targetProfitPerUnit: parseOpt(targetProfit),
    availableCapital: parseOpt(availableCapital),
    bulkQuantity: parseOpt(bulkQuantity),
    bulkUnitImportPrice: parseOpt(bulkUnitPrice),
  });

  const hasAnyResult =
    calc.maxAllowableLandedCost !== null ||
    calc.breakEvenLandedCost !== null ||
    calc.landedCostPerUnit !== null ||
    calc.totalImportCashNeeded !== null ||
    calc.trialVsBulk !== null;

  function toggleAdvanced() {
    const next = !showAdvanced;
    setShowAdvanced(next);
    if (next && onAdvancedOpened) onAdvancedOpened();
  }

  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
        <div className="flex items-center gap-2">
          <Calculator size={18} className="text-[#0B47CF]" />
          <h2 className="text-base font-bold text-[#0B1321]">
            Tính nhanh giá nhập tối đa và lời lỗ
          </h2>
        </div>
        <button
          type="button"
          onClick={toggleAdvanced}
          className="inline-flex items-center gap-1 rounded-lg border border-[#DCE6F5] bg-[#F5F8FE] px-3 py-1.5 text-xs font-semibold text-[#0B47CF] hover:bg-[#ECF3FE]"
        >
          {showAdvanced ? (
            <>
              Ẩn tùy chọn nâng cao <ChevronUp size={14} />
            </>
          ) : (
            <>
              Tùy chọn nâng cao <ChevronDown size={14} />
            </>
          )}
        </button>
      </div>

      {/* 2-Column Layout: Left = Inputs, Right = Live Calculation Results */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN: Inputs */}
        <div className="space-y-4 lg:col-span-7">
          {/* Compact AI Natural Language Quick Fill */}
          <div className="space-y-2 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-3">
            <label className="label mb-0 flex items-center">
              <span>Nhập nhanh bằng AI</span>
              <TermHelpTip
                term="Nhập nhanh bằng AI"
                meaning="Gõ một câu mô tả số lượng, giá nhập, giá bán, phí sàn... AI chỉ điền đúng số bạn nêu, không tự đoán phần còn thiếu."
              />
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                className="input flex-1 bg-white text-xs sm:text-sm"
                placeholder="Gõ mô tả số lượng, giá nhập, giá bán, phí sàn..."
                value={nlSentence}
                onChange={(e) => setNlSentence(e.target.value)}
              />
              <button
                type="button"
                disabled={nlBusy || !nlSentence.trim()}
                onClick={applyNaturalLanguage}
                className="btn-primary shrink-0 text-xs sm:text-sm"
              >
                {nlBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                Điền vào ô tính
              </button>
            </div>
            {nlError && <p className="text-xs font-medium text-[#A4202E]">{nlError}</p>}
          </div>

          {/* Core 2-Column Aligned Inputs */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label flex items-center">
                <span>Giá nhập xưởng báo (VNĐ/SP)</span>
                <TermHelpTip
                  term="Giá nhập xưởng báo"
                  meaning="Đơn giá 1 sản phẩm xưởng chào trước khi cộng cước giao về kho."
                />
              </label>
              <MoneyInput
                className={`input num ${missingCls('unitImportPrice')}`}
                value={unitImportPrice}
                onValueChange={(val) => {
                  setUnitImportPrice(val);
                  clearMissing('unitImportPrice');
                }}
              />
            </div>

            <div>
              <label className="label flex items-center">
                <span>Số lượng dự kiến nhập</span>
                <TermHelpTip
                  term="Số lượng dự kiến nhập"
                  meaning="Tổng số sản phẩm dự kiến đặt ở lô này để tính tổng vốn và chia cước về kho."
                />
              </label>
              <MoneyInput
                allowDecimal={false}
                className={`input num ${missingCls('quantity')}`}
                value={quantity}
                onValueChange={(val) => {
                  setQuantity(val);
                  clearMissing('quantity');
                }}
              />
            </div>

            <div>
              <label className="label flex items-center">
                <span>Giá bán dự kiến (VNĐ/SP)</span>
                <TermHelpTip
                  term="Giá bán dự kiến"
                  meaning="Giá dự kiến bán cho khách trên sàn hoặc tại shop để tính ngược ra trần giá vốn."
                />
              </label>
              <MoneyInput
                className={`input num ${missingCls('sellingPrice')}`}
                value={sellingPrice}
                onValueChange={(val) => {
                  setSellingPrice(val);
                  clearMissing('sellingPrice');
                }}
              />
            </div>

            <div>
              <label className="label flex items-center">
                <span>Phí sàn (%)</span>
                <TermHelpTip
                  term="Phí sàn (%)"
                  meaning="Tổng % chiết khấu sàn (hoa hồng, thanh toán, freeship...). Nhập 0 nếu bán trực tiếp không qua sàn."
                />
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                className={`input num ${missingCls('platformFeePercent')}`}
                value={platformFeePercent}
                onChange={(e) => {
                  setPlatformFeePercent(e.target.value);
                  clearMissing('platformFeePercent');
                }}
              />
            </div>

            <div>
              <label className="label flex items-center">
                <span>Lãi mục tiêu / đơn (VNĐ)</span>
                <TermHelpTip
                  term="Lãi mục tiêu / đơn"
                  meaning="Số tiền lời tối thiểu bạn muốn giữ lại trên mỗi sản phẩm sau khi trừ giá vốn và chi phí bán."
                />
              </label>
              <MoneyInput
                allowNegative
                className={`input num ${missingCls('targetProfit')}`}
                value={targetProfit}
                onValueChange={(val) => {
                  setTargetProfit(val);
                  clearMissing('targetProfit');
                }}
              />
            </div>

            <div>
              <label className="label flex items-center">
                <span>Vốn có sẵn (VNĐ)</span>
                <TermHelpTip
                  term="Vốn có sẵn"
                  meaning="Tổng tiền bạn dự định chi cho lô hàng này để kiểm tra ngay xem lô hàng có vượt ngân sách hay không."
                />
              </label>
              <MoneyInput
                className="input num"
                value={availableCapital}
                onValueChange={(val) => setAvailableCapital(val)}
              />
            </div>
          </div>

          {/* Optional Advanced Inputs in Clean 2-Column Grid */}
          {showAdvanced && (
            <div className="grid grid-cols-1 gap-3.5 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4 sm:grid-cols-2">
              <div>
                <label className="label flex items-center">
                  <span>Cước giao về kho (VNĐ)</span>
                  <TermHelpTip
                    term="Cước giao về kho"
                    meaning="Tổng phí vận chuyển cả lô về tới kho, sẽ được chia đều cho số lượng dự kiến nhập."
                  />
                </label>
                <MoneyInput
                  className={`input num ${missingCls('shippingFee') || 'bg-white'}`}
                  value={shippingFee}
                  onValueChange={(val) => {
                    setShippingFee(val);
                    clearMissing('shippingFee');
                  }}
                />
              </div>
              <div>
                <label className="label flex items-center">
                  <span>Phí sàn cố định (VNĐ/đơn)</span>
                  <TermHelpTip
                    term="Phí sàn cố định"
                    meaning="Dùng nếu bạn muốn nhập số tiền phí sàn cố định thay cho tỷ lệ %."
                  />
                </label>
                <MoneyInput
                  className="input num bg-white"
                  value={platformFeeAmount}
                  onValueChange={(val) => {
                    setPlatformFeeAmount(val);
                    clearMissing('platformFeePercent');
                  }}
                />
              </div>
              <div>
                <label className="label flex items-center">
                  <span>Chi phí bán khác / đơn (VNĐ)</span>
                  <TermHelpTip
                    term="Chi phí bán khác"
                    meaning="Các chi phí đi kèm mỗi đơn như quảng cáo, hộp đóng gói, băng keo, voucher shop."
                  />
                </label>
                <MoneyInput
                  className="input num bg-white"
                  value={otherSellingCosts}
                  onValueChange={(val) => setOtherSellingCosts(val)}
                />
              </div>
              <div>
                <label className="label flex items-center">
                  <span>Số lượng bậc nhập lớn</span>
                  <TermHelpTip
                    term="So sánh bậc nhập lớn"
                    meaning="Nhập số lượng mức sỉ lớn hơn để tính xem cần bỏ thêm bao nhiêu vốn đổi lấy mức giảm giá."
                  />
                </label>
                <MoneyInput
                  allowDecimal={false}
                  className="input num bg-white"
                  value={bulkQuantity}
                  onValueChange={(val) => setBulkQuantity(val)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Đơn giá bậc nhập lớn (VNĐ)</label>
                <MoneyInput
                  className="input num bg-white"
                  value={bulkUnitPrice}
                  onValueChange={(val) => setBulkUnitPrice(val)}
                />
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Clean Live Results Panel */}
        <div className="lg:col-span-5">
          <div className="flex h-full flex-col rounded-[16px] border border-[#DCE6F5] bg-[#F8FAFE] p-4 sm:p-5">
            <div className="border-b border-[#E7EEF9] pb-2.5 text-xs font-bold uppercase tracking-wider text-[#475569]">
              Kết quả tính nhanh
            </div>

            {!hasAnyResult ? (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#94A3B8] shadow-sm">
                  <Calculator size={20} />
                </span>
                <p className="mt-3 text-xs font-medium text-[#64748B]">
                  Nhập số liệu bên trái để xem kết quả ngay
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {(calc.maxAllowableLandedCost !== null || calc.breakEvenLandedCost !== null) && (
                  <div className="rounded-[14px] border border-[#BFD4F5] bg-[#ECF3FE] p-3.5">
                    <div className="flex items-center text-xs font-semibold text-[#475569]">
                      <span>Trần giá vốn tối đa / SP</span>
                      <TermHelpTip
                        term="Trần giá vốn tối đa"
                        formula="Giá bán − phí sàn − chi phí bán khác − lãi mục tiêu"
                        meaning="Mức giá nhập về kho cao nhất để vẫn đạt đúng mục tiêu lợi nhuận."
                      />
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[#0B47CF]">
                      {calc.maxAllowableLandedCost !== null ? (
                        <span className="num">{formatVND(calc.maxAllowableLandedCost)}</span>
                      ) : (
                        <span className="num text-base">
                          Hòa vốn: {formatVND(calc.breakEvenLandedCost!)}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {calc.landedCostPerUnit !== null && (
                  <div
                    className={`rounded-[14px] border p-3.5 ${
                      calc.exceedsMaxLandedCost
                        ? 'border-[#F5C2C7] bg-[#FDECEE]'
                        : 'border-[#DCE6F5] bg-white'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#475569]">Giá vốn tạm tính / SP</div>
                    <div
                      className={`mt-1 text-xl font-extrabold ${
                        calc.exceedsMaxLandedCost ? 'text-[#A4202E]' : 'text-[#0B1321]'
                      }`}
                    >
                      <span className="num">{formatVND(calc.landedCostPerUnit)}</span>
                    </div>
                    {calc.missingImportComponents.length > 0 && (
                      <p className="mt-1 text-[11px] font-medium text-[#8A5A00]">
                        Chưa gồm: {calc.missingImportComponents.join(', ')}
                      </p>
                    )}
                    {calc.exceedsMaxLandedCost && (
                      <p className="mt-1 text-[11px] font-bold text-[#A4202E]">
                        Vượt trần giá vốn cho phép
                      </p>
                    )}
                  </div>
                )}

                {calc.totalImportCashNeeded !== null && (
                  <div
                    className={`rounded-[14px] border p-3.5 ${
                      calc.exceedsAvailableCapital
                        ? 'border-[#F5C2C7] bg-[#FDECEE]'
                        : 'border-[#DCE6F5] bg-white'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#475569]">Tổng vốn lô hàng</div>
                    <div
                      className={`mt-1 text-xl font-extrabold ${
                        calc.exceedsAvailableCapital ? 'text-[#A4202E]' : 'text-[#0B1321]'
                      }`}
                    >
                      <span className="num">{formatVND(calc.totalImportCashNeeded)}</span>
                    </div>
                    {calc.exceedsAvailableCapital && calc.capitalShortfall !== null && (
                      <p className="mt-1 text-[11px] font-bold text-[#A4202E]">
                        Thiếu vốn: <span className="num">{formatVND(calc.capitalShortfall)}</span>
                      </p>
                    )}
                    {calc.estimatedProfitPerUnit !== null && (
                      <p className="mt-1 text-[11px] text-[#475569]">
                        Lãi ước tính / đơn:{' '}
                        <b
                          className={`num ${
                            calc.estimatedProfitPerUnit >= 0 ? 'text-[#126B33]' : 'text-[#A4202E]'
                          }`}
                        >
                          {formatVND(calc.estimatedProfitPerUnit)}
                        </b>
                      </p>
                    )}
                  </div>
                )}

                {calc.trialVsBulk && (
                  <div className="rounded-[12px] border border-[#BFD7FB] bg-white p-3 text-xs text-[#0B1321]">
                    <div className="font-bold text-[#0B47CF]">So sánh nhập thử vs nhập lớn</div>
                    <p className="mt-1 leading-relaxed text-[#475569]">
                      Nhập thử:{' '}
                      <b className="num text-[#0B1321]">{formatVND(calc.trialVsBulk.trialTotalCapital)}</b> · Nhập lớn:{' '}
                      <b className="num text-[#0B1321]">{formatVND(calc.trialVsBulk.bulkTotalCapital)}</b> (thêm{' '}
                      <b className="num text-[#0B47CF]">{formatVND(calc.trialVsBulk.extraCapitalForBulk)}</b> để giảm{' '}
                      <b className="num text-[#15803D]">{formatVND(calc.trialVsBulk.unitPriceSavings)}/SP</b>).
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
