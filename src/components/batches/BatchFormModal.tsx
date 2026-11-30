'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  PackagePlus,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  formatVND,
  type DimensionUnit,
  type ProcurementMode,
  type SellingFeeBasis,
  type SellingFeeLineInput,
  type WeightUnit,
} from '@/lib/economics-engine';
import {
  createBatchRecord,
  parseSavedDefaultDepositBudget,
  updateBatchMetadata,
} from '@/lib/procurement-actions';
import {
  extractDefaultsFromLatestBatch,
  sanitizeSellingFeeLinesForBatch,
} from '@/lib/batch-form-defaults';
import {
  getSourcingPreset,
  SOURCING_COUNTRY_LIST,
  SUPPORTED_CURRENCIES,
} from '@/lib/sourcing-presets';
import { PROCUREMENT_CONCEPT_FORMULAS } from '@/lib/ui-mode-hints';
import TermHelpTip from '@/components/ui/TermHelpTip';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import { animateModalIn, useGSAP } from '@/lib/motion';
import type { Batch } from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import {
  isUserProfilesTableKnownMissing,
  markUserProfilesUnavailable,
  readLocalProfile,
} from '@/lib/local-profile-store';

const MODES: { value: ProcurementMode; label: string; shortDesc: string; weightsHint: string }[] = [
  {
    value: 'starter_test',
    label: 'Nhập thử mẫu mới',
    shortDesc: 'Ưu tiên nhẹ tiền cọc để giảm rủi ro',
    weightsHint: 'Giá 35% · Cọc 50% · Tốc độ 15%',
  },
  {
    value: 'regular_restock',
    label: 'Bổ sung kho định kỳ',
    shortDesc: 'Ưu tiên tối ưu giá vốn tốt nhất',
    weightsHint: 'Giá 60% · Cọc 20% · Tốc độ 20%',
  },
  {
    value: 'campaign_urgent',
    label: 'Nhập gấp chạy sale',
    shortDesc: 'Ưu tiên giao hàng nhanh đúng hẹn',
    weightsHint: 'Giá 30% · Cọc 20% · Tốc độ 50%',
  },
];

const STATUS_OPTIONS: { value: Batch['status']; label: string }[] = [
  { value: 'open', label: 'Đang thu thập báo giá' },
  { value: 'negotiating', label: 'Đang đàm phán' },
  { value: 'selected', label: 'Đã chốt xưởng' },
  { value: 'archived', label: 'Đã lưu trữ' },
];

export default function BatchFormModal({
  batch,
  onClose,
  onCreated,
}: {
  batch?: Batch;
  onClose: () => void;
  onCreated: () => void;
}) {
  const isEditing = Boolean(batch);
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [showUnitOverrides, setShowUnitOverrides] = useState(false);

  const [title, setTitle] = useState(batch?.title ?? '');
  const [product, setProduct] = useState(batch?.product_name ?? '');
  const [unit, setUnit] = useState(batch?.unit_label ?? 'cái');
  const [mode, setMode] = useState<ProcurementMode>(batch?.procurement_mode ?? 'starter_test');
  const [qty, setQty] = useState(batch ? String(batch.target_quantity) : '');
  const [originCountry, setOriginCountry] = useState(batch?.origin_country_code ?? 'VN');
  const [defaultCurrency, setDefaultCurrency] = useState(batch?.default_currency ?? 'VND');
  const [defaultWeightUnit, setDefaultWeightUnit] = useState<WeightUnit>(
    batch?.default_weight_unit ?? 'kg'
  );
  const [defaultLengthUnit, setDefaultLengthUnit] = useState<DimensionUnit>(
    batch?.default_length_unit ?? 'cm'
  );
  const [platformFeePercent, setPlatformFeePercent] = useState(
    batch && batch.platform_fee_percent !== null && batch.platform_fee_percent !== undefined
      ? String(batch.platform_fee_percent)
      : ''
  );
  const [contingencyPercent, setContingencyPercent] = useState(
    batch && batch.contingency_percent !== null && batch.contingency_percent !== undefined
      ? String(batch.contingency_percent)
      : ''
  );
  const [sellingFeeLines, setSellingFeeLines] = useState<SellingFeeLineInput[]>(
    batch?.selling_fee_lines ?? []
  );
  const [prefilledFromLatest, setPrefilledFromLatest] = useState(false);
  const [maxBudget, setMaxBudget] = useState(
    batch && batch.max_deposit_budget !== null ? String(batch.max_deposit_budget) : ''
  );
  const [savedDefaultBudget, setSavedDefaultBudget] = useState<number | null>(null);
  const [status, setStatus] = useState<Batch['status']>(batch?.status ?? 'open');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const userTouchedRef = useRef({ sourcing: false, fees: false });

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active || !user) return;
      setSavedDefaultBudget(
        parseSavedDefaultDepositBudget(
          (user.user_metadata ?? null) as Record<string, unknown> | null
        )
      );
      if (batch) return;

      // P11: tự điền sẵn nguồn hàng, tiền tệ, hệ đo, phí sàn %, dự phòng %, chi phí bán khác từ đợt gần nhất
      const { data: latestBatch } = await supabase
        .from('procurement_batches')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!active) return;

      const latestDefaults = extractDefaultsFromLatestBatch(latestBatch as Batch | null);
      if (latestDefaults) {
        if (!userTouchedRef.current.sourcing) {
          setOriginCountry(latestDefaults.originCountry);
          setDefaultCurrency(latestDefaults.defaultCurrency);
          setDefaultWeightUnit(latestDefaults.defaultWeightUnit);
          setDefaultLengthUnit(latestDefaults.defaultLengthUnit);
        }
        if (!userTouchedRef.current.fees) {
          setPlatformFeePercent(latestDefaults.platformFeePercent);
          setContingencyPercent(latestDefaults.contingencyPercent);
          setSellingFeeLines(latestDefaults.sellingFeeLines);
        }
        setPrefilledFromLatest(true);
        return;
      }

      // Chưa có đợt nào -> giữ nguyên mặc định cũ theo hồ sơ người dùng
      supabaseClientProfileLoad(user.id);
    });

    function supabaseClientProfileLoad(uid: string) {
      const localTypes = readLocalProfile(uid).sourcing_types ?? [];
      if (localTypes.length > 0 && !userTouchedRef.current.sourcing) {
        const firstCode = localTypes[0];
        const preset = getSourcingPreset(firstCode);
        setOriginCountry(firstCode);
        if (preset.currency) setDefaultCurrency(preset.currency);
        if (preset.weightUnit) setDefaultWeightUnit(preset.weightUnit);
        if (preset.lengthUnit) setDefaultLengthUnit(preset.lengthUnit);
      }
      if (isUserProfilesTableKnownMissing()) return;
      supabase
        .from('user_profiles')
        .select('sourcing_types')
        .eq('user_id', uid)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error) {
            markUserProfilesUnavailable(error);
            return;
          }
          if (!active || !data || userTouchedRef.current.sourcing) return;
          const types = Array.isArray(data.sourcing_types) ? (data.sourcing_types as string[]) : [];
          if (types.length > 0) {
            const firstCode = types[0];
            const preset = getSourcingPreset(firstCode);
            setOriginCountry(firstCode);
            if (preset.currency) setDefaultCurrency(preset.currency);
            if (preset.weightUnit) setDefaultWeightUnit(preset.weightUnit);
            if (preset.lengthUnit) setDefaultLengthUnit(preset.lengthUnit);
          }
        });
    }

    return () => {
      active = false;
    };
  }, [batch]);

  function handleCountryChange(nextCode: string) {
    userTouchedRef.current.sourcing = true;
    setOriginCountry(nextCode);
    const preset = getSourcingPreset(nextCode);
    if (preset.currency) {
      setDefaultCurrency(preset.currency);
    } else {
      setDefaultCurrency('');
      setShowUnitOverrides(true);
    }
    if (preset.weightUnit) setDefaultWeightUnit(preset.weightUnit);
    if (preset.lengthUnit) setDefaultLengthUnit(preset.lengthUnit);
  }

  useGSAP(
    () => {
      animateModalIn(backdropRef.current, dialogRef.current);
    },
    { scope: backdropRef }
  );

  const step1Valid = title.trim().length > 0 && product.trim().length > 0 && (isEditing || (parseLocaleNumber(qty) ?? 0) > 0);

  async function submit() {
    setBusy(true);
    setErr(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setErr('Phiên đăng nhập đã hết hạn.');
      setBusy(false);
      return;
    }

    const parsedQty = Math.max(0, Math.floor(parseLocaleNumber(qty) ?? 0));

    if (batch) {
      const { error } = await runWithRetry(() =>
        updateBatchMetadata(supabase as never, batch.id, {
          title,
          product_name: product,
          unit_label: unit,
          procurement_mode: mode,
          target_quantity: parsedQty,
          status,
        })
      );
      setBusy(false);
      if (error) setErr(formatDbError(error));
      else onCreated();
      return;
    }

    const budgetNum = parseLocaleNumber(maxBudget);
    const parsedBudget = budgetNum !== null ? Math.max(0, budgetNum) : null;
    const platformFeeNum = parseLocaleNumber(platformFeePercent);
    const parsedPlatformFee =
      platformFeeNum !== null ? Math.min(100, Math.max(0, platformFeeNum)) : undefined;
    const contingencyNum = parseLocaleNumber(contingencyPercent);
    const parsedContingency =
      contingencyNum !== null ? Math.min(100, Math.max(0, contingencyNum)) : undefined;
    const cleanedSellingFees = sanitizeSellingFeeLinesForBatch(sellingFeeLines);

    const { error } = await createBatchRecord(supabase as never, user.id, {
      title,
      product_name: product,
      unit_label: unit,
      procurement_mode: mode,
      target_quantity: parsedQty,
      max_deposit_budget: parsedBudget,
      origin_country_code: originCountry,
      default_currency: defaultCurrency || 'VND',
      default_weight_unit: defaultWeightUnit,
      default_length_unit: defaultLengthUnit,
      platform_fee_percent: parsedPlatformFee,
      contingency_percent: parsedContingency,
      selling_fee_lines: cleanedSellingFees.length > 0 ? cleanedSellingFees : undefined,
    });
    setBusy(false);
    if (error) setErr(formatDbError(error));
    else onCreated();
  }

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0B1321]/45 p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? 'Chỉnh sửa đợt nhập hàng' : 'Tạo đợt nhập hàng'}
        className="qw-dash-card relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#0B47CF] via-[#C9A96E] to-transparent"
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E7EEF9] px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[#ECF3FE] text-[#0B47CF]">
              {isEditing ? <Pencil size={17} /> : <PackagePlus size={17} />}
            </span>
            <h2 className="text-base font-bold text-[#0B1321]">
              {isEditing ? 'Chỉnh sửa đợt nhập' : 'Tạo đợt nhập mới'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Đóng hộp thoại"
            className="rounded-lg p-1.5 text-[#475569] transition-colors hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        {/* Interactive Step Indicator (Create Mode) */}
        {!isEditing && (
          <div className="flex items-center gap-2 border-b border-[#EDF2FA] bg-[#F8FAFE] px-5 py-2.5">
            <button
              type="button"
              onClick={() => setStep(1)}
              className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                step === 1
                  ? 'bg-[#0B47CF] text-white'
                  : 'bg-[#E6F6EC] text-[#126B33] hover:opacity-90'
              }`}
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/20 text-[10px] font-bold">
                {step > 1 ? <Check size={11} strokeWidth={3} /> : '1'}
              </span>
              <span>Mặt hàng</span>
            </button>
            <span className="h-px flex-1 bg-[#DCE6F5]" aria-hidden="true" />
            <button
              type="button"
              disabled={!step1Valid}
              onClick={() => step1Valid && setStep(2)}
              className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                step === 2
                  ? 'bg-[#0B47CF] text-white'
                  : 'bg-white text-[#475569] hover:text-[#0B1321]'
              }`}
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-black/10 text-[10px] font-bold">
                2
              </span>
              <span>Mục tiêu &amp; nguồn</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {(isEditing || step === 1) && (
            <div className="space-y-4">
              <div>
                <label className="label" htmlFor="qw-batch-title">
                  Tên đợt nhập *
                </label>
                <input
                  id="qw-batch-title"
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="qw-batch-product">
                    Mặt hàng *
                  </label>
                  <input
                    id="qw-batch-product"
                    className="input"
                    value={product}
                    onChange={(e) => setProduct(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="qw-batch-unit">
                    Đơn vị
                  </label>
                  <input
                    id="qw-batch-unit"
                    className="input"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="label" htmlFor="qw-batch-qty">
                  Số lượng dự kiến *
                </label>
                <input
                  id="qw-batch-qty"
                  className="input num"
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </div>

              {isEditing && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Mục tiêu đợt nhập</label>
                    <select
                      className="input"
                      value={mode}
                      onChange={(e) => setMode(e.target.value as ProcurementMode)}
                    >
                      {MODES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Trạng thái đợt nhập</label>
                    <select
                      className="input"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as Batch['status'])}
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {!isEditing && step === 2 && (
            <div className="space-y-4">
              {/* Compact summary of Step 1 with quick edit */}
              <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] px-3.5 py-2.5 text-xs">
                <div className="min-w-0 truncate text-[#475569]">
                  <span className="font-bold text-[#0B1321]">{title}</span> · {product} (
                  <span className="num font-semibold text-[#0B47CF]">
                    {qty} {unit}
                  </span>
                  )
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="shrink-0 font-semibold text-[#0B47CF] hover:underline"
                >
                  Sửa lại
                </button>
              </div>

              <div>
                <label className="label">Mục tiêu đợt nhập</label>
                <div className="grid grid-cols-1 gap-2">
                  {MODES.map((m) => {
                    const active = mode === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setMode(m.value)}
                        className={`flex items-start justify-between gap-3 rounded-[12px] border p-3 text-left transition-colors ${
                          active
                            ? 'border-[#0B47CF] bg-[#ECF3FE]/70'
                            : 'border-[#DCE6F5] bg-white hover:border-[#6BA3F5]'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-bold text-[#0B1321]">{m.label}</div>
                          <div className="mt-0.5 text-xs text-[#475569]">{m.shortDesc}</div>
                        </div>
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            active
                              ? 'border-[#0B47CF] bg-[#0B47CF] text-white'
                              : 'border-[#CBD5E1] bg-white'
                          }`}
                        >
                          {active && <Check size={12} strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {prefilledFromLatest && (
                <div className="rounded-[10px] border border-[#BFD4F5] bg-[#ECF3FE]/60 px-3 py-2 text-[11px] font-medium text-[#0B47CF]">
                  Đã tự điền nguồn hàng, hệ đo và chi phí bán theo đợt gần nhất. Bạn có thể sửa lại bất kỳ ô nào.
                </div>
              )}

              <div className="space-y-2.5 rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] p-3.5">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="min-w-[180px] flex-1">
                    <label className="label">Nguồn hàng chính</label>
                    <select
                      className="input bg-white text-xs sm:text-sm"
                      value={originCountry}
                      onChange={(e) => handleCountryChange(e.target.value)}
                    >
                      {SOURCING_COUNTRY_LIST.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowUnitOverrides((v) => !v)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-semibold text-[#0B47CF] hover:bg-white"
                  >
                    <span>
                      {defaultCurrency || 'Chọn tiền tệ'} · {defaultWeightUnit}/{defaultLengthUnit}
                    </span>
                    {showUnitOverrides ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </div>

                {showUnitOverrides && (
                  <div className="grid grid-cols-3 gap-2 border-t border-[#DCE6F5] pt-2.5">
                    <div>
                      <label className="label">Tiền tệ</label>
                      <select
                        className="input bg-white text-xs"
                        value={defaultCurrency}
                        onChange={(e) => {
                          userTouchedRef.current.sourcing = true;
                          setDefaultCurrency(e.target.value);
                        }}
                      >
                        <option value="">Chọn...</option>
                        {SUPPORTED_CURRENCIES.map((cur) => (
                          <option key={cur.code} value={cur.code}>
                            {cur.code}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label">Hệ cân</label>
                      <select
                        className="input bg-white text-xs"
                        value={defaultWeightUnit}
                        onChange={(e) => {
                          userTouchedRef.current.sourcing = true;
                          setDefaultWeightUnit(e.target.value as WeightUnit);
                        }}
                      >
                        <option value="kg">kg</option>
                        <option value="lb">lb</option>
                        <option value="g">g</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Kích thước</label>
                      <select
                        className="input bg-white text-xs"
                        value={defaultLengthUnit}
                        onChange={(e) => {
                          userTouchedRef.current.sourcing = true;
                          setDefaultLengthUnit(e.target.value as DimensionUnit);
                        }}
                      >
                        <option value="cm">cm</option>
                        <option value="inch">inch</option>
                        <option value="m">m</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Phí sàn, dự phòng phát sinh & chi phí bán khác */}
              <div className="space-y-3 rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] p-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="qw-batch-platform-fee">
                      Phí sàn (%)
                    </label>
                    <input
                      id="qw-batch-platform-fee"
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      className="input num bg-white text-xs sm:text-sm"
                      value={platformFeePercent}
                      onChange={(e) => {
                        userTouchedRef.current.fees = true;
                        setPlatformFeePercent(e.target.value);
                      }}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="qw-batch-contingency">
                      Dự phòng phát sinh (%)
                    </label>
                    <input
                      id="qw-batch-contingency"
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      className="input num bg-white text-xs sm:text-sm"
                      value={contingencyPercent}
                      onChange={(e) => {
                        userTouchedRef.current.fees = true;
                        setContingencyPercent(e.target.value);
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-[#DCE6F5] pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#334155]">
                      Chi phí bán khác ({sellingFeeLines.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        userTouchedRef.current.fees = true;
                        setSellingFeeLines((prev) => [
                          ...prev,
                          {
                            id: `sf-${Date.now()}-${prev.length}`,
                            label: '',
                            basis: 'listed_price',
                            ratePercent: null,
                            fixedAmount: null,
                            payer: 'shop',
                            status: 'confirmed',
                          },
                        ]);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B47CF] hover:underline"
                    >
                      <Plus size={13} /> Thêm khoản phí
                    </button>
                  </div>

                  {sellingFeeLines.map((line, idx) => (
                    <div
                      key={line.id}
                      className="grid grid-cols-1 gap-1.5 rounded-[10px] border border-[#DCE6F5] bg-white p-2 sm:grid-cols-12"
                    >
                      <input
                        className="input text-xs sm:col-span-4"
                        placeholder="Tên khoản phí"
                        value={line.label}
                        onChange={(e) => {
                          userTouchedRef.current.fees = true;
                          setSellingFeeLines((prev) =>
                            prev.map((x, j) => (j === idx ? { ...x, label: e.target.value } : x))
                          );
                        }}
                      />
                      <select
                        className="input text-xs sm:col-span-4"
                        value={line.basis}
                        onChange={(e) => {
                          userTouchedRef.current.fees = true;
                          setSellingFeeLines((prev) =>
                            prev.map((x, j) =>
                              j === idx ? { ...x, basis: e.target.value as SellingFeeBasis } : x
                            )
                          );
                        }}
                      >
                        <option value="listed_price">% giá niêm yết</option>
                        <option value="customer_paid">% khách trả</option>
                        <option value="settlement_amount">% quyết toán</option>
                        <option value="fixed_per_order">Cố định / đơn</option>
                      </select>
                      {line.basis === 'fixed_per_order' ? (
                        <MoneyInput
                          className="input num text-xs sm:col-span-3"
                          placeholder="VNĐ"
                          value={line.fixedAmount ?? ''}
                          onValueChange={(val) => {
                            userTouchedRef.current.fees = true;
                            const parsed = parseLocaleNumber(val);
                            setSellingFeeLines((prev) =>
                              prev.map((x, j) =>
                                j === idx
                                  ? {
                                      ...x,
                                      fixedAmount: parsed,
                                    }
                                  : x
                              )
                            );
                          }}
                        />
                      ) : (
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          className="input num text-xs sm:col-span-3"
                          placeholder="%"
                          value={line.ratePercent ?? ''}
                          onChange={(e) => {
                            userTouchedRef.current.fees = true;
                            const parsed = parseLocaleNumber(e.target.value);
                            setSellingFeeLines((prev) =>
                              prev.map((x, j) =>
                                j === idx
                                  ? {
                                      ...x,
                                      ratePercent: parsed,
                                    }
                                  : x
                              )
                            );
                          }}
                        />
                      )}
                      <button
                        type="button"
                        aria-label="Xóa khoản phí"
                        onClick={() => {
                          userTouchedRef.current.fees = true;
                          setSellingFeeLines((prev) => prev.filter((_, j) => j !== idx));
                        }}
                        className="inline-flex items-center justify-center rounded-lg px-2 py-1 text-xs font-semibold text-[#A4202E] hover:bg-[#FDECEE] sm:col-span-1"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="label flex items-center" htmlFor="qw-batch-budget">
                  <span>Số tiền tối đa có thể chuyển hôm nay (VNĐ)</span>
                  <TermHelpTip
                    term={PROCUREMENT_CONCEPT_FORMULAS[1].term}
                    formula={PROCUREMENT_CONCEPT_FORMULAS[1].formula}
                    meaning={PROCUREMENT_CONCEPT_FORMULAS[1].meaning}
                  />
                </label>
                <MoneyInput
                  id="qw-batch-budget"
                  className="input num"
                  value={maxBudget}
                  onValueChange={(val) => setMaxBudget(val)}
                />
                {savedDefaultBudget !== null && maxBudget.trim() === '' && (
                  <button
                    type="button"
                    onClick={() => setMaxBudget(String(savedDefaultBudget))}
                    className="mt-1.5 text-left text-xs font-semibold text-[#0B47CF] hover:underline"
                  >
                    Dùng mức đã lưu trong cài đặt ({formatVND(savedDefaultBudget)})
                  </button>
                )}
              </div>
            </div>
          )}

          {err && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[12px] bg-[#FDECEE] px-3 py-2.5 text-xs font-semibold text-[#A4202E]"
            >
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>{err}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2.5 border-t border-[#E7EEF9] bg-white px-5 py-3.5">
          {!isEditing && step === 2 ? (
            <button type="button" className="btn-ghost" onClick={() => setStep(1)}>
              <ArrowLeft size={15} /> Quay lại
            </button>
          ) : (
            <button type="button" className="btn-ghost" onClick={onClose}>
              Hủy
            </button>
          )}

          {!isEditing && step === 1 ? (
            <button
              type="button"
              className="btn-primary"
              disabled={!step1Valid}
              onClick={() => setStep(2)}
            >
              <span>Tiếp theo</span>
              <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              disabled={busy || !step1Valid || (!isEditing && !defaultCurrency)}
              onClick={submit}
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              <span>{isEditing ? 'Lưu thay đổi' : 'Tạo đợt nhập'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
