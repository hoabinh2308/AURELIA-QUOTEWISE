'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  calculateMaxAllowableLandedCost,
  calculateRequiredQuantity,
  CM_PER_INCH,
  convertDimensionsToCm,
  convertWeightToKg,
  formatVND,
  getDefaultWeightsForMode,
  KG_PER_LB,
  type DimensionUnit,
  type ProcurementMode,
  type SellingFeeBasis,
  type SellingFeeLineInput,
  type WeightUnit,
} from '@/lib/economics-engine';
import { parseSavedDefaultDepositBudget } from '@/lib/procurement-actions';
import {
  getSourcingPreset,
  SOURCING_COUNTRY_LIST,
  SUPPORTED_CURRENCIES,
} from '@/lib/sourcing-presets';
import { PROCUREMENT_CONCEPT_FORMULAS } from '@/lib/ui-mode-hints';
import { SHOW_RANKING } from '@/lib/feature-flags';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import TermHelpTip from '@/components/ui/TermHelpTip';
import MoneyInput from '@/components/ui/MoneyInput';
import type { Batch } from '@/types/database';

const MODES: { value: ProcurementMode; label: string; hint: string }[] = [
  { value: 'starter_test', label: 'Nhập thử mẫu mới', hint: 'Ưu tiên nhẹ cọc' },
  { value: 'regular_restock', label: 'Nhập bổ sung kho định kỳ', hint: 'Ưu tiên giá vốn 60%' },
  { value: 'campaign_urgent', label: 'Nhập gấp chạy sale / livestream', hint: 'Ưu tiên giao nhanh' },
];

export default function EconomicsControlBar({
  batch,
  onChange,
  onSave,
  saving,
}: {
  batch: Batch;
  onChange: (p: Partial<Batch>) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const required = calculateRequiredQuantity(batch.target_quantity, batch.usable_inventory);
  const numOrNull = (v: string) => parseLocaleNumber(v);
  const [savedDefaultBudget, setSavedDefaultBudget] = useState<number | null>(null);
  const [showSellingFeeEditor, setShowSellingFeeEditor] = useState(false);
  const [showLogisticsInputs, setShowLogisticsInputs] = useState(false);
  const [showReferenceRanking, setShowReferenceRanking] = useState(false);
  const [showConceptFormulas, setShowConceptFormulas] = useState(false);

  const feeLines: SellingFeeLineInput[] = batch.selling_fee_lines ?? [];
  const ceilingCalc = calculateMaxAllowableLandedCost({
    sellingPrice: batch.expected_selling_price,
    platformFeePercent: batch.platform_fee_percent,
    sellingFeeLines: feeLines.length > 0 ? feeLines : undefined,
    targetProfitPerUnit: batch.target_profit_per_unit ?? null,
  });

  useEffect(() => {
    let active = true;
    createClient()
      .auth.getUser()
      .then(({ data: { user } }) => {
        if (!active || !user) return;
        setSavedDefaultBudget(
          parseSavedDefaultDepositBudget((user.user_metadata ?? null) as Record<string, unknown> | null)
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const sliders: {
    key: 'weight_cost' | 'weight_deposit' | 'weight_speed';
    label: string;
    color: string;
    dot: string;
  }[] = [
    { key: 'weight_cost', label: 'Ưu tiên giá vốn thấp', color: 'accent-[#0B47CF]', dot: 'bg-[#0B47CF]' },
    { key: 'weight_deposit', label: 'Ưu tiên nhẹ vốn cọc', color: 'accent-[#15803D]', dot: 'bg-[#15803D]' },
    { key: 'weight_speed', label: 'Ưu tiên giao nhanh', color: 'accent-[#F5A623]', dot: 'bg-[#F5A623]' },
  ];

  const totalW = Math.max(0, batch.weight_cost) + Math.max(0, batch.weight_deposit) + Math.max(0, batch.weight_speed);
  const pctCost = totalW > 0 ? Math.round((Math.max(0, batch.weight_cost) / totalW) * 100) : 34;
  const pctDep = totalW > 0 ? Math.round((Math.max(0, batch.weight_deposit) / totalW) * 100) : 33;
  const pctSpeed = totalW > 0 ? Math.max(0, 100 - pctCost - pctDep) : 33;

  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={17} className="text-[#0B47CF]" />
          <h2 className="text-base font-bold text-[#0B1321]">Mục tiêu và giới hạn đợt nhập</h2>
        </div>
        <div className="rounded-full bg-[#ECF3FE] px-3.5 py-1 text-xs font-semibold text-[#0B47CF] sm:text-sm">
          Lượng cần nhập thực tế ={' '}
          <span className="num">
            {required} {batch.unit_label}
          </span>
        </div>
      </div>

      {/* 6 Economic Constraint Inputs — Balanced 2x3 Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="label">Lượng muốn có</label>
          <input
            className="input num"
            type="number"
            min={0}
            value={batch.target_quantity}
            onChange={(e) => onChange({ target_quantity: Math.max(0, parseLocaleNumber(e.target.value) ?? 0) })}
          />
        </div>
        <div>
          <label className="label">Tồn kho dùng được</label>
          <input
            className="input num"
            type="number"
            min={0}
            value={batch.usable_inventory}
            onChange={(e) => onChange({ usable_inventory: Math.max(0, parseLocaleNumber(e.target.value) ?? 0) })}
          />
        </div>
        <div>
          <label className="label">
            Giá bán lẻ dự kiến (VNĐ/SP) <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
          </label>
          <MoneyInput
            className="input num"
            value={batch.expected_selling_price ?? ''}
            onValueChange={(val) => onChange({ expected_selling_price: numOrNull(val) })}
          />
        </div>
        <div>
          <label className="label">
            Phí sàn / bán hàng (%) <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
          </label>
          <input
            className="input num"
            type="number"
            min={0}
            max={100}
            value={batch.platform_fee_percent ?? ''}
            onChange={(e) => {
              const raw = numOrNull(e.target.value);
              onChange({
                platform_fee_percent: raw === null ? null : Math.min(100, Math.max(0, raw)),
              });
            }}
          />
        </div>
        <div>
          <label className="label flex items-center">
            <span>
              Số tiền tối đa có thể chuyển hôm nay (VNĐ){' '}
              <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
            </span>
            <TermHelpTip
              term={PROCUREMENT_CONCEPT_FORMULAS[1].term}
              formula={PROCUREMENT_CONCEPT_FORMULAS[1].formula}
              meaning={PROCUREMENT_CONCEPT_FORMULAS[1].meaning}
            />
          </label>
          <MoneyInput
            className="input num"
            value={batch.max_deposit_budget ?? ''}
            onValueChange={(val) => onChange({ max_deposit_budget: numOrNull(val) })}
          />
          {savedDefaultBudget !== null && batch.max_deposit_budget === null && (
            <button
              type="button"
              onClick={() => onChange({ max_deposit_budget: savedDefaultBudget })}
              className="mt-1 block text-left text-[11px] font-semibold text-[#0B47CF] hover:underline"
            >
              Dùng mức đã lưu trong cài đặt ({formatVND(savedDefaultBudget)})
            </button>
          )}
        </div>
        <div>
          <label className="label">
            Hạn chót nhận hàng <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
          </label>
          <input
            className="input"
            type="date"
            value={batch.required_delivery_date ?? ''}
            onChange={(e) => onChange({ required_delivery_date: e.target.value || null })}
          />
        </div>
      </div>

      {/* Target Profit, Selling Fee Lines & Live Max Allowable Landed Cost */}
      <div className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-[#F5F8FE] p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="label">
                Lãi mục tiêu / đơn (VNĐ) <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
              </label>
              <MoneyInput
                allowNegative
                className="input num bg-white"
                value={batch.target_profit_per_unit ?? ''}
                onValueChange={(val) => onChange({ target_profit_per_unit: numOrNull(val) })}
              />
            </div>
            <div>
              <label className="label flex items-center">
                <span>
                  Dự phòng phát sinh (%) <span className="font-normal text-[#94A3B8]">(tùy chọn)</span>
                </span>
                <TermHelpTip
                  term={PROCUREMENT_CONCEPT_FORMULAS[2].term}
                  formula={PROCUREMENT_CONCEPT_FORMULAS[2].formula}
                  meaning={PROCUREMENT_CONCEPT_FORMULAS[2].meaning}
                />
              </label>
              <input
                className="input num bg-white"
                type="number"
                min={0}
                max={100}
                step="any"
                value={batch.contingency_percent ?? ''}
                onChange={(e) => {
                  const raw = numOrNull(e.target.value);
                  onChange({
                    contingency_percent: raw === null ? null : Math.min(100, Math.max(0, raw)),
                  });
                }}
              />
            </div>
            <div className="flex flex-col justify-center">
              <div className="flex items-center text-xs font-semibold text-[#475569]">
                <span>Trần giá vốn tối đa về kho / SP</span>
                <TermHelpTip
                  term={PROCUREMENT_CONCEPT_FORMULAS[2].term}
                  formula={PROCUREMENT_CONCEPT_FORMULAS[2].formula}
                  meaning={PROCUREMENT_CONCEPT_FORMULAS[2].meaning}
                />
              </div>
              <div className="mt-1 text-lg font-extrabold text-[#0B47CF]">
                {ceilingCalc.maxAllowableLandedCost !== null ? (
                  <span className="num">{formatVND(ceilingCalc.maxAllowableLandedCost)}</span>
                ) : ceilingCalc.breakEvenLandedCost !== null ? (
                  <span className="num text-sm">Hòa vốn: {formatVND(ceilingCalc.breakEvenLandedCost)}</span>
                ) : (
                  <span className="text-sm font-semibold text-[#94A3B8]">Chưa có</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSellingFeeEditor((v) => !v)}
            className="btn-ghost bg-white px-3 py-1.5 text-xs"
          >
            {showSellingFeeEditor
              ? 'Ẩn dòng phí bán chi tiết'
              : `Dòng phí bán theo cơ sở (${feeLines.length})`}
          </button>
        </div>

        {showSellingFeeEditor && (
          <div className="space-y-2 border-t border-[#DCE6F5] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#475569]">
                Chỉ cộng gộp các khoản phí có cùng cách tính.
              </span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    selling_fee_lines: [
                      ...feeLines,
                      {
                        id: `sf-${Date.now()}`,
                        label: '',
                        basis: 'listed_price',
                        ratePercent: null,
                        fixedAmount: null,
                        payer: 'shop',
                        status: 'confirmed',
                      },
                    ],
                  })
                }
                className="text-xs font-bold text-[#0B47CF] hover:underline"
              >
                + Thêm dòng phí bán
              </button>
            </div>
            {feeLines.map((line, idx) => (
              <div key={line.id} className="grid grid-cols-1 gap-2 rounded-lg border border-[#DCE6F5] bg-white p-2.5 sm:grid-cols-12">
                <input
                  className="input text-xs sm:col-span-4"
                  placeholder="Tên khoản phí bán"
                  value={line.label}
                  onChange={(e) =>
                    onChange({
                      selling_fee_lines: feeLines.map((x, j) =>
                        j === idx ? { ...x, label: e.target.value } : x
                      ),
                    })
                  }
                />
                <select
                  className="input text-xs sm:col-span-4"
                  value={line.basis}
                  onChange={(e) =>
                    onChange({
                      selling_fee_lines: feeLines.map((x, j) =>
                        j === idx ? { ...x, basis: e.target.value as SellingFeeBasis } : x
                      ),
                    })
                  }
                >
                  <option value="listed_price">% trên giá niêm yết</option>
                  <option value="customer_paid">% trên giá khách trả</option>
                  <option value="settlement_amount">% trên tiền quyết toán</option>
                  <option value="fixed_per_order">Số tiền cố định / đơn</option>
                </select>
                {line.basis === 'fixed_per_order' ? (
                  <MoneyInput
                    className="input num text-xs sm:col-span-3"
                    placeholder="Số tiền (VNĐ)"
                    value={line.fixedAmount ?? ''}
                    onValueChange={(val) =>
                      onChange({
                        selling_fee_lines: feeLines.map((x, j) =>
                          j === idx ? { ...x, fixedAmount: numOrNull(val) } : x
                        ),
                      })
                    }
                  />
                ) : (
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    className="input num text-xs sm:col-span-3"
                    placeholder="Tỷ lệ (%)"
                    value={line.ratePercent ?? ''}
                    onChange={(e) =>
                      onChange({
                        selling_fee_lines: feeLines.map((x, j) =>
                          j === idx ? { ...x, ratePercent: numOrNull(e.target.value) } : x
                        ),
                      })
                    }
                  />
                )}
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      selling_fee_lines: feeLines.filter((_, j) => j !== idx),
                    })
                  }
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-[#A4202E] hover:bg-[#FDECEE] sm:col-span-1"
                >
                  Xóa
                </button>
                <div className="flex flex-wrap items-center gap-2 sm:col-span-12">
                  <label className="text-[11px] font-semibold text-[#475569]">Bên chịu:</label>
                  <select
                    className="input max-w-[160px] text-xs"
                    value={line.payer ?? 'shop'}
                    onChange={(e) =>
                      onChange({
                        selling_fee_lines: feeLines.map((x, j) =>
                          j === idx
                            ? {
                                ...x,
                                payer: e.target.value as 'shop' | 'customer' | 'platform',
                              }
                            : x
                        ),
                      })
                    }
                  >
                    <option value="shop">Shop chịu</option>
                    <option value="customer">Khách hàng chịu</option>
                    <option value="platform">Sàn tài trợ</option>
                  </select>
                  <input
                    className="input flex-1 text-xs"
                    placeholder="Nguồn biểu phí / sao kê"
                    value={line.sourceRef ?? ''}
                    onChange={(e) =>
                      onChange({
                        selling_fee_lines: feeLines.map((x, j) =>
                          j === idx ? { ...x, sourceRef: e.target.value || null } : x
                        ),
                      })
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Sourcing Country, Currency & Shipment Weight / Dimensions */}
      <div className="rounded-[14px] border border-[#DCE6F5] bg-white">
        <button
          type="button"
          aria-expanded={showLogisticsInputs}
          onClick={() => setShowLogisticsInputs((v) => !v)}
          className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-[#0B1321] hover:bg-[#F8FAFE]"
        >
          <span>
            Nguồn hàng, tiền tệ &amp; kích thước kiện{' '}
            <span className="font-normal text-[#64748B]">
              ({batch.origin_country_code ?? 'VN'} · {batch.default_currency ?? 'VND'} · {batch.default_weight_unit ?? 'kg'}/{batch.default_length_unit ?? 'cm'})
            </span>
          </span>
          {showLogisticsInputs ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {showLogisticsInputs && (
        <div className="space-y-3 border-t border-[#E7EEF9] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label">Nguồn hàng của đợt</label>
            <select
              className="input text-xs sm:text-sm"
              value={batch.origin_country_code ?? 'VN'}
              onChange={(e) => {
                const code = e.target.value;
                const preset = getSourcingPreset(code);
                onChange({
                  sourcing_scope: code === 'VN' ? 'domestic' : 'foreign',
                  origin_country_code: code,
                  ...(preset.currency ? { default_currency: preset.currency } : {}),
                  ...(preset.weightUnit ? { default_weight_unit: preset.weightUnit } : {}),
                  ...(preset.lengthUnit ? { default_length_unit: preset.lengthUnit } : {}),
                });
              }}
            >
              {SOURCING_COUNTRY_LIST.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Tiền tệ mặc định</label>
            <select
              className="input text-xs sm:text-sm"
              value={batch.default_currency ?? 'VND'}
              onChange={(e) => onChange({ default_currency: e.target.value })}
            >
              {SUPPORTED_CURRENCIES.map((cur) => (
                <option key={cur.code} value={cur.code}>
                  {cur.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Hệ đo cân nặng</label>
            <select
              className="input text-xs sm:text-sm"
              value={batch.default_weight_unit ?? 'kg'}
              onChange={(e) => onChange({ default_weight_unit: e.target.value as WeightUnit })}
            >
              <option value="kg">Kilogram (kg)</option>
              <option value="lb">Pound (lb)</option>
              <option value="g">Gram (g)</option>
            </select>
          </div>
          <div>
            <label className="label">Hệ đo kích thước</label>
            <select
              className="input text-xs sm:text-sm"
              value={batch.default_length_unit ?? 'cm'}
              onChange={(e) => onChange({ default_length_unit: e.target.value as DimensionUnit })}
            >
              <option value="cm">Centimet (cm)</option>
              <option value="inch">Inch (in)</option>
              <option value="m">Mét (m)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="label">Kho nhận hàng</label>
            <input
              className="input"
              placeholder="Nhập tỉnh/thành nhận hàng"
              value={batch.destination_warehouse ?? ''}
              onChange={(e) => onChange({ destination_warehouse: e.target.value || null })}
            />
          </div>
          <div>
            <label className="label flex items-center">
              <span>Tổng cân thực tế ({batch.default_weight_unit ?? 'kg'})</span>
              <TermHelpTip
                term={PROCUREMENT_CONCEPT_FORMULAS[3].term}
                formula={PROCUREMENT_CONCEPT_FORMULAS[3].formula}
                meaning={PROCUREMENT_CONCEPT_FORMULAS[3].meaning}
              />
            </label>
            <input
              className="input num"
              type="number"
              min={0}
              step="any"
              value={
                batch.actual_weight_kg === null || batch.actual_weight_kg === undefined
                  ? ''
                  : batch.default_weight_unit === 'lb'
                  ? Number((batch.actual_weight_kg / KG_PER_LB).toFixed(6))
                  : batch.default_weight_unit === 'g'
                  ? Number((batch.actual_weight_kg * 1000).toFixed(3))
                  : batch.actual_weight_kg
              }
              onChange={(e) => {
                const raw = numOrNull(e.target.value);
                onChange({
                  actual_weight_kg:
                    raw === null
                      ? null
                      : convertWeightToKg(raw, (batch.default_weight_unit ?? 'kg') as WeightUnit),
                });
              }}
            />
            {batch.actual_weight_kg !== null &&
              batch.actual_weight_kg !== undefined &&
              batch.default_weight_unit &&
              batch.default_weight_unit !== 'kg' && (
                <p className="num mt-1 text-[11px] text-[#0B47CF]">
                  = {Number(batch.actual_weight_kg.toFixed(7))} kg
                </p>
              )}
          </div>
          <div>
            <label className="label">Dài kiện ({batch.default_length_unit ?? 'cm'})</label>
            <input
              className="input num"
              type="number"
              min={0}
              step="any"
              placeholder="Chiều dài"
              value={
                batch.package_length_cm === null || batch.package_length_cm === undefined
                  ? ''
                  : batch.default_length_unit === 'inch'
                  ? Number((batch.package_length_cm / CM_PER_INCH).toFixed(4))
                  : batch.default_length_unit === 'm'
                  ? Number((batch.package_length_cm / 100).toFixed(4))
                  : batch.package_length_cm
              }
              onChange={(e) => {
                const raw = numOrNull(e.target.value);
                const dims =
                  raw === null
                    ? null
                    : convertDimensionsToCm({
                        length: raw,
                        width: 1,
                        height: 1,
                        unit: (batch.default_length_unit ?? 'cm') as DimensionUnit,
                      });
                onChange({ package_length_cm: dims ? dims.lengthCm : null });
              }}
            />
          </div>
          <div>
            <label className="label">Rộng kiện ({batch.default_length_unit ?? 'cm'})</label>
            <input
              className="input num"
              type="number"
              min={0}
              step="any"
              placeholder="Chiều rộng"
              value={
                batch.package_width_cm === null || batch.package_width_cm === undefined
                  ? ''
                  : batch.default_length_unit === 'inch'
                  ? Number((batch.package_width_cm / CM_PER_INCH).toFixed(4))
                  : batch.default_length_unit === 'm'
                  ? Number((batch.package_width_cm / 100).toFixed(4))
                  : batch.package_width_cm
              }
              onChange={(e) => {
                const raw = numOrNull(e.target.value);
                const dims =
                  raw === null
                    ? null
                    : convertDimensionsToCm({
                        length: 1,
                        width: raw,
                        height: 1,
                        unit: (batch.default_length_unit ?? 'cm') as DimensionUnit,
                      });
                onChange({ package_width_cm: dims ? dims.widthCm : null });
              }}
            />
          </div>
          <div>
            <label className="label">Cao kiện ({batch.default_length_unit ?? 'cm'})</label>
            <input
              className="input num"
              type="number"
              min={0}
              step="any"
              placeholder="Chiều cao"
              value={
                batch.package_height_cm === null || batch.package_height_cm === undefined
                  ? ''
                  : batch.default_length_unit === 'inch'
                  ? Number((batch.package_height_cm / CM_PER_INCH).toFixed(4))
                  : batch.default_length_unit === 'm'
                  ? Number((batch.package_height_cm / 100).toFixed(4))
                  : batch.package_height_cm
              }
              onChange={(e) => {
                const raw = numOrNull(e.target.value);
                const dims =
                  raw === null
                    ? null
                    : convertDimensionsToCm({
                        length: 1,
                        width: 1,
                        height: raw,
                        unit: (batch.default_length_unit ?? 'cm') as DimensionUnit,
                      });
                onChange({ package_height_cm: dims ? dims.heightCm : null });
              }}
            />
          </div>
        </div>
        {batch.package_length_cm &&
          batch.package_width_cm &&
          batch.package_height_cm &&
          batch.default_length_unit &&
          batch.default_length_unit !== 'cm' && (
            <p className="num text-[11px] text-[#0B47CF]">
              Quy đổi chuẩn: {Number(batch.package_length_cm.toFixed(4))} ×{' '}
              {Number(batch.package_width_cm.toFixed(4))} ×{' '}
              {Number(batch.package_height_cm.toFixed(4))} cm (thể tích{' '}
              {Number(
                (
                  batch.package_length_cm *
                  batch.package_width_cm *
                  batch.package_height_cm
                ).toFixed(3)
              ).toLocaleString('vi-VN')}{' '}
              cm³)
            </p>
          )}
        </div>
        )}
      </div>

      {/* Collapsible Reference Ranking Weights ("Xếp hạng tham khảo", hidden by default) + Save Action */}
      <div className="space-y-3.5 rounded-[16px] border border-[#DCE6F5] bg-[#F5F8FE] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowConceptFormulas((v) => !v)}
            className="text-left text-xs font-semibold text-[#475569] hover:text-[#0B47CF] hover:underline"
          >
            {showConceptFormulas
              ? 'Ẩn giải thích công thức tại chỗ'
              : 'Giải thích tại chỗ: MOQ, Cọc, Giá vốn, Cân quy đổi'}
          </button>
          {SHOW_RANKING && (
            <button
              type="button"
              onClick={() => setShowReferenceRanking((v) => !v)}
              className="text-left text-xs font-bold text-[#0B47CF] hover:underline"
            >
              {showReferenceRanking
                ? 'Ẩn xếp hạng tham khảo'
                : 'Mở xếp hạng tham khảo'}
            </button>
          )}
          <button type="button" className="btn-primary text-xs sm:text-sm" disabled={saving} onClick={onSave}>
            {saving ? 'Đang lưu...' : 'Lưu cấu hình đợt nhập'}
          </button>
        </div>

        {showConceptFormulas && (
          <div className="grid gap-2.5 border-t border-[#DCE6F5] pt-3 sm:grid-cols-2">
            {PROCUREMENT_CONCEPT_FORMULAS.map((item) => (
              <div key={item.term} className="rounded-[10px] border border-[#DCE6F5] bg-white p-2.5 text-xs">
                <div className="font-bold text-[#0B47CF]">{item.term}</div>
                <div className="mt-0.5 font-semibold text-[#0B1321]">{item.formula}</div>
                <p className="mt-0.5 text-[11px] text-[#475569]">{item.meaning}</p>
              </div>
            ))}
          </div>
        )}

        {SHOW_RANKING && showReferenceRanking && (
          <div className="space-y-4 border-t border-[#DCE6F5] pt-3.5">
            <div className="grid gap-2.5 sm:grid-cols-3">
              {MODES.map((m) => {
                const active = batch.procurement_mode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => {
                      const w = getDefaultWeightsForMode(m.value);
                      onChange({
                        procurement_mode: m.value,
                        weight_cost: w.cost,
                        weight_deposit: w.deposit,
                        weight_speed: w.speed,
                      });
                    }}
                    className={`flex flex-col items-start rounded-[12px] border p-3 text-left transition-all duration-150 ${
                      active
                        ? 'border-2 border-[#0B47CF] bg-[#ECF3FE] text-[#0B1321]'
                        : 'border-[#DCE6F5] bg-white text-[#475569] hover:border-[#6BA3F5] hover:bg-[#F5F8FE]'
                    }`}
                  >
                    <span className={`text-xs font-bold ${active ? 'text-[#0B47CF]' : 'text-[#0B1321]'}`}>
                      {m.label}
                    </span>
                    <span className="mt-0.5 text-xs text-[#475569]">{m.hint}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {sliders.map((sl) => (
                <div key={sl.key}>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1321]">
                      <span className={`h-2.5 w-2.5 rounded-full ${sl.dot}`} />
                      {sl.label}
                    </span>
                    <span className="num text-[#0B1321]">{batch[sl.key]}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    aria-label={sl.label}
                    className={`w-full cursor-pointer ${sl.color}`}
                    value={batch[sl.key]}
                    onChange={(e) => onChange({ [sl.key]: Number(e.target.value) })}
                  />
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#D6E7FA]">
                <div
                  className="bg-[#0B47CF] transition-all duration-150"
                  style={{ width: `${pctCost}%` }}
                  title={`Giá vốn: ${pctCost}%`}
                />
                <div
                  className="bg-[#15803D] transition-all duration-150"
                  style={{ width: `${pctDep}%` }}
                  title={`Nhẹ vốn cọc: ${pctDep}%`}
                />
                <div
                  className="bg-[#F5A623] transition-all duration-150"
                  style={{ width: `${pctSpeed}%` }}
                  title={`Giao nhanh: ${pctSpeed}%`}
                />
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-[#475569]">
                <span>
                  Giá vốn: <b className="num text-[#0B47CF]">{pctCost}%</b>
                </span>
                <span>
                  Nhẹ vốn cọc: <b className="num text-[#15803D]">{pctDep}%</b>
                </span>
                <span>
                  Giao nhanh: <b className="num text-[#8A5A00]">{pctSpeed}%</b>
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
