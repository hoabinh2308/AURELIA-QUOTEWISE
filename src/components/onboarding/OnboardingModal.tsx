'use client';

import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { SOURCING_COUNTRY_LIST } from '@/lib/sourcing-presets';
import { recordAnonymousUsageEvent } from '@/lib/usage-tracker';
import {
  isUserProfilesTableKnownMissing,
  markUserProfilesUnavailable,
  mergeLocalProfile,
} from '@/lib/local-profile-store';

const SELLING_OPTIONS = [
  { value: 'already_selling', label: 'Đang bán online (sàn, mạng xã hội, web)' },
  { value: 'preparing', label: 'Đang chuẩn bị mở bán đợt đầu' },
  { value: 'offline_only', label: 'Bán tại cửa hàng hoặc bỏ sỉ' },
] as const;

const EXPERIENCE_OPTIONS = [
  { value: 'first_time', label: 'Chưa nhập đợt nào, lần đầu tìm nguồn' },
  { value: 'few_batches', label: 'Đã nhập vài đợt nhỏ để thử' },
  { value: 'regular_importer', label: 'Đã nhập hàng đều đặn nhiều đợt' },
] as const;

const GOAL_OPTIONS = [
  { value: 'cash_before_deposit', label: 'Biết hôm nay cần chuyển bao nhiêu trước khi cọc' },
  { value: 'max_landed_cost', label: 'Tính giá nhập tối đa để không bán bị lỗ' },
  { value: 'compare_quotes', label: 'Tách số và so sánh nhiều báo giá xưởng' },
  { value: 'keep_commitments', label: 'Lưu lại cam kết bảo hiểm và điều khoản giao hàng' },
] as const;

const QUESTIONS = [
  {
    title: '1. Bạn đã bán hàng online chưa?',
    subtitle: 'Chọn một đáp án phù hợp với bạn.',
  },
  {
    title: '2. Bạn đã nhập khoảng mấy đợt hàng?',
    subtitle: 'Chọn mức kinh nghiệm nhập hàng hiện tại của bạn.',
  },
  {
    title: '3. Bạn thường nhập hàng từ đâu?',
    subtitle: 'Có thể chọn nhiều nguồn để gợi ý đúng tiền tệ và đơn vị đo.',
  },
  {
    title: '4. Mức vốn dự kiến mỗi lần nhập',
    subtitle: '',
  },
  {
    title: '5. Bạn muốn QuoteWise giúp việc gì trước?',
    subtitle: 'Chọn nhu cầu chính để bắt đầu nhanh.',
  },
] as const;

const TOTAL_STEPS = QUESTIONS.length;

export default function OnboardingModal({
  userId,
  userMetadata,
  onCompleted,
}: {
  userId: string;
  userMetadata?: Record<string, unknown> | null;
  onCompleted: (notice?: string) => void;
}) {
  const [step, setStep] = useState(0);
  const [sellingExperience, setSellingExperience] = useState<string>('');
  const [experienceLevel, setExperienceLevel] = useState<string>('');
  const [sourcingTypes, setSourcingTypes] = useState<string[]>([]);
  const [capitalRange, setCapitalRange] = useState<string>('');
  const [primaryGoal, setPrimaryGoal] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const currentQuestion = QUESTIONS[step];
  const isLastStep = step === TOTAL_STEPS - 1;

  function toggleCountry(code: string) {
    setSourcingTypes((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  }

  function handleNext() {
    if (isLastStep) {
      void saveOnboarding(false);
    } else {
      setStep((prev) => Math.min(TOTAL_STEPS - 1, prev + 1));
    }
  }

  function handleBack() {
    setStep((prev) => Math.max(0, prev - 1));
  }

  async function saveOnboarding(skipped: boolean) {
    setSaving(true);
    setErr(null);
    const supabase = createClient();

    const payload = {
      user_id: userId,
      selling_experience: skipped ? null : sellingExperience || null,
      experience_level: skipped ? null : experienceLevel || null,
      sourcing_types: skipped ? [] : sourcingTypes,
      capital_range: skipped ? null : capitalRange.trim() || null,
      primary_goal: skipped ? null : primaryGoal || null,
      onboarding_completed: true,
    };

    mergeLocalProfile(userId, {
      onboarding_completed: true,
      sourcing_types: skipped ? [] : sourcingTypes,
    });

    if (!isUserProfilesTableKnownMissing()) {
      const { error } = await supabase
        .from('user_profiles')
        .upsert(payload, { onConflict: 'user_id' });

      if (error && !markUserProfilesUnavailable(error)) {
        setSaving(false);
        setErr(error.message);
        return;
      }
    }

    await recordAnonymousUsageEvent(
      supabase as never,
      {
        eventName: skipped ? 'onboarding_skipped' : 'onboarding_completed',
        metadata: {
          sourcing_count: sourcingTypes.length,
          has_goal: Boolean(primaryGoal),
        },
      },
      userMetadata
    );

    setSaving(false);
    onCompleted(skipped ? undefined : 'Đã lưu thông tin làm quen.');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1321]/45 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Câu hỏi làm quen nhanh"
        className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-[24px] border border-[#DCE6F5] bg-white shadow-drawer sm:max-w-lg"
      >
        {/* Quiz-style lighter blue top header */}
        <div className="bg-gradient-to-br from-[#5B9BFF] to-[#3B82F6] px-6 pb-6 pt-5 text-white">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center rounded-full bg-white/20 px-3 py-1 text-xs font-bold tracking-wide text-white">
              Câu {step + 1} / {TOTAL_STEPS}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => saveOnboarding(true)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-white/90 transition-colors hover:bg-white/20 hover:text-white"
            >
              <X size={14} /> Bỏ qua
            </button>
          </div>

          {/* Step progress bar */}
          <div className="mt-3.5 flex gap-1.5">
            {QUESTIONS.map((_, idx) => (
              <div
                key={idx}
                className={`h-1.5 flex-1 rounded-full transition-all duration-200 ${
                  idx <= step ? 'bg-white' : 'bg-white/30'
                }`}
              />
            ))}
          </div>

          <h2 className="mt-5 text-xl font-extrabold leading-snug tracking-[-0.015em] text-white sm:text-[22px]">
            {currentQuestion.title}
          </h2>
          {currentQuestion.subtitle && (
            <p className="mt-1.5 text-xs text-white/85 sm:text-sm">{currentQuestion.subtitle}</p>
          )}
        </div>

        {/* Quiz options body */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {step === 0 && (
            <div className="space-y-2.5">
              {SELLING_OPTIONS.map((opt) => {
                const selected = sellingExperience === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSellingExperience(opt.value)}
                    className={`flex w-full items-center justify-between gap-3 rounded-[14px] px-4 py-3.5 text-left text-sm transition-all ${
                      selected
                        ? 'bg-[#EFF6FF] font-bold text-[#2563EB] ring-2 ring-[#3B82F6]'
                        : 'bg-[#F1F5F9] font-medium text-[#0B1321] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check size={17} className="shrink-0 text-[#3B82F6]" />}
                  </button>
                );
              })}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-2.5">
              {EXPERIENCE_OPTIONS.map((opt) => {
                const selected = experienceLevel === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setExperienceLevel(opt.value)}
                    className={`flex w-full items-center justify-between gap-3 rounded-[14px] px-4 py-3.5 text-left text-sm transition-all ${
                      selected
                        ? 'bg-[#EFF6FF] font-bold text-[#2563EB] ring-2 ring-[#3B82F6]'
                        : 'bg-[#F1F5F9] font-medium text-[#0B1321] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check size={17} className="shrink-0 text-[#3B82F6]" />}
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {SOURCING_COUNTRY_LIST.map((c) => {
                const active = sourcingTypes.includes(c.code);
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => toggleCountry(c.code)}
                    className={`flex items-start justify-between gap-2 rounded-[14px] px-3.5 py-3 text-left transition-all ${
                      active
                        ? 'bg-[#EFF6FF] text-[#2563EB] ring-2 ring-[#3B82F6]'
                        : 'bg-[#F1F5F9] text-[#0B1321] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold leading-snug">{c.label}</div>
                      <div className="mt-0.5 text-[11px] text-[#64748B]">
                        {c.currency
                          ? `${c.currency} · ${c.weightUnit} / ${c.lengthUnit}`
                          : 'Tự chọn tiền tệ và đơn vị'}
                      </div>
                    </div>
                    {active && <Check size={16} className="mt-0.5 shrink-0 text-[#3B82F6]" />}
                  </button>
                );
              })}
            </div>
          )}

          {step === 3 && (
            <div className="py-2">
              <input
                className="input rounded-[14px] bg-[#F8FAFC] px-4 py-3.5 text-sm"
                placeholder="Để trống nếu chưa xác định"
                value={capitalRange}
                onChange={(e) => setCapitalRange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleNext();
                  }
                }}
              />
            </div>
          )}

          {step === 4 && (
            <div className="space-y-2.5">
              {GOAL_OPTIONS.map((opt) => {
                const selected = primaryGoal === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPrimaryGoal(opt.value)}
                    className={`flex w-full items-center justify-between gap-3 rounded-[14px] px-4 py-3.5 text-left text-sm transition-all ${
                      selected
                        ? 'bg-[#EFF6FF] font-bold text-[#2563EB] ring-2 ring-[#3B82F6]'
                        : 'bg-[#F1F5F9] font-medium text-[#0B1321] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check size={17} className="shrink-0 text-[#3B82F6]" />}
                  </button>
                );
              })}
            </div>
          )}

          {err && (
            <div className="mt-4 rounded-[12px] border border-[#F5C2C7] bg-[#FDECEE] p-3 text-xs font-medium text-[#A4202E]">
              {err}
            </div>
          )}
        </div>

        {/* Quiz footer CTA */}
        <div className="space-y-3 border-t border-[#DCE6F5] bg-white px-6 pb-5 pt-4">
          <button
            type="button"
            disabled={saving}
            onClick={handleNext}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#3B82F6] px-6 py-2.5 text-sm font-bold text-white shadow-soft transition-all hover:bg-[#2563EB] disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 size={16} className="animate-spin" /> Đang lưu...
              </>
            ) : isLastStep ? (
              <>
                <CheckCircle2 size={16} /> Bắt đầu sử dụng
              </>
            ) : (
              <>
                Tiếp theo <ArrowRight size={16} />
              </>
            )}
          </button>

          {step > 0 && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={saving}
                onClick={handleBack}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#475569] hover:text-[#2563EB]"
              >
                <ArrowLeft size={14} /> Quay lại
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
