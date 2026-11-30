'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { ArrowLeft, ArrowRight, CheckCircle2, Image as ImageIcon, X } from 'lucide-react';

export interface GuideRoadmapStep {
  id: string;
  stepNumber: number;
  shortTitle: string;
  title: string;
  summary: string;
  bullets: string[];
  screenshotCaption: string;
  screenshotSrc?: string;
  screenshotAlt?: string;
}

const STEP_PALETTE = [
  { pill: '#D99B26', ring: '#B97E12', num: '#B97E12', soft: '#FFF8E8' },
  { pill: '#D46A4C', ring: '#B44F33', num: '#B44F33', soft: '#FEF2EE' },
  { pill: '#B84A69', ring: '#953450', num: '#953450', soft: '#FDF1F4' },
  { pill: '#4B5299', ring: '#363C7A', num: '#363C7A', soft: '#F1F2FA' },
  { pill: '#0F7682', ring: '#0B5A63', num: '#0B5A63', soft: '#ECF8F9' },
  { pill: '#2E7D52', ring: '#1F613D', num: '#1F613D', soft: '#EDF8F1' },
];

export default function GuideRoadmap({ steps }: { steps: GuideRoadmapStep[] }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const activeStep = activeIndex !== null ? steps[activeIndex] ?? null : null;
  const activeColor =
    activeIndex !== null ? STEP_PALETTE[activeIndex % STEP_PALETTE.length] : STEP_PALETTE[0];

  useEffect(() => {
    if (activeIndex === null) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setActiveIndex(null);
      } else if (e.key === 'ArrowRight') {
        setActiveIndex((prev) => (prev !== null && prev < steps.length - 1 ? prev + 1 : prev));
      } else if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, steps.length]);

  const arcRadius = 40;
  const rowHeight = arcRadius * 2; // 80px exact C1-continuous pitch
  const topStem = 22;
  const bottomStem = 24;
  const svgCenterX = 50;
  const svgWidth = 100;
  const svgHeight = topStem + steps.length * rowHeight + bottomStem;

  // Build mathematically C1-continuous serpentine S-curve path
  const pathParts: string[] = [`M ${svgCenterX} 4 L ${svgCenterX} ${topStem}`];
  for (let i = 0; i < steps.length; i += 1) {
    const endY = topStem + (i + 1) * rowHeight;
    // Odd steps (index 0, 2, 4): pill on LEFT, curve wraps RIGHT (sweep=1)
    // Even steps (index 1, 3, 5): pill on RIGHT, curve wraps LEFT (sweep=0)
    const sweep = i % 2 === 0 ? 1 : 0;
    pathParts.push(`A ${arcRadius} ${arcRadius} 0 0 ${sweep} ${svgCenterX} ${endY}`);
  }
  pathParts.push(`L ${svgCenterX} ${svgHeight - 4}`);
  const serpentinePath = pathParts.join(' ');

  return (
    <div className="py-2">
      <div className="mb-5 text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#0B47CF]">
          Quy trình sử dụng
        </p>
        <h3 className="mt-1 text-lg font-extrabold tracking-[-0.02em] text-[#0B1321] sm:text-xl">
          6 bước nhập hàng chuẩn trên QuoteWise
        </h3>
        <p className="mt-1 text-xs text-[#64748B]">Bấm vào từng bước để mở hướng dẫn chi tiết</p>
      </div>

      {/* Serpentine S-Curve Infographic */}
      <div
        className="relative mx-auto w-full max-w-[540px]"
        style={{ height: svgHeight }}
      >
        {/* Continuous SVG S-Curve Track */}
        <svg
          width={svgWidth}
          height={svgHeight}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2"
        >
          <path
            d={serpentinePath}
            stroke="#1E3554"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={svgCenterX} cy="4" r="4" fill="#0B47CF" />
          <circle cx={svgCenterX} cy={svgHeight - 4} r="4" fill="#2E7D52" />
        </svg>

        {/* Alternating Left / Right Clickable Step Pills */}
        {steps.map((step, idx) => {
          const isLeft = idx % 2 === 0;
          const color = STEP_PALETTE[idx % STEP_PALETTE.length];
          const centerY = topStem + idx * rowHeight + arcRadius;

          return (
            <div
              key={step.id}
              className="absolute inset-x-0 flex items-center"
              style={{
                top: centerY - 31,
                height: 62,
              }}
            >
              <button
                type="button"
                onClick={() => setActiveIndex(idx)}
                style={{
                  backgroundColor: color.pill,
                }}
                className={`group relative flex h-[60px] w-[calc(50%+30px)] items-center rounded-full shadow-[0_6px_18px_rgba(11,19,33,0.12)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105 hover:shadow-[0_10px_24px_rgba(11,19,33,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B47CF] focus-visible:ring-offset-2 ${
                  isLeft
                    ? 'mr-auto flex-row justify-between pl-4 pr-[6px] text-right sm:pl-6'
                    : 'ml-auto flex-row-reverse justify-between pl-[6px] pr-4 text-left sm:pr-6'
                }`}
              >
                <span className="min-w-0 flex-1 px-2 text-[11px] font-extrabold uppercase leading-tight tracking-[0.02em] text-white sm:text-xs">
                  {step.shortTitle}
                </span>

                {/* 3D White Numbered Badge tucked at exact center of the S-curve */}
                <span
                  style={{ color: color.num }}
                  className="num flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full border-[3px] border-white/90 bg-gradient-to-b from-white to-[#EEF2F7] text-lg font-black shadow-[inset_0_2px_4px_rgba(15,23,42,0.14),0_2px_6px_rgba(15,23,42,0.18)] transition-transform duration-200 group-hover:scale-105"
                >
                  {step.stepNumber}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Step Detail Pop-up Modal */}
      {activeStep && activeIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1321]/50 p-4 backdrop-blur-[2px]"
          onClick={() => setActiveIndex(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Hướng dẫn bước ${activeStep.stepNumber}: ${activeStep.title}`}
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-[22px] border border-[#DCE6F5] bg-white shadow-drawer"
          >
            {/* Top Color Strip */}
            <div
              aria-hidden="true"
              className="h-1.5 w-full"
              style={{ backgroundColor: activeColor.pill }}
            />

            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[#EDF2FA] px-5 py-4">
              <div className="flex items-center gap-3">
                <span
                  style={{ backgroundColor: activeColor.pill }}
                  className="num flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-black text-white shadow-sm"
                >
                  {activeStep.stepNumber}
                </span>
                <div>
                  <span
                    style={{ backgroundColor: activeColor.soft, color: activeColor.num }}
                    className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  >
                    Bước {activeStep.stepNumber} / {steps.length}
                  </span>
                  <h4 className="mt-1 text-base font-extrabold leading-snug text-[#0B1321]">
                    {activeStep.title}
                  </h4>
                </div>
              </div>

              <button
                type="button"
                aria-label="Đóng hướng dẫn bước"
                onClick={() => setActiveIndex(null)}
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F5F8FE] hover:text-[#0B1321]"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <p className="text-xs font-semibold text-[#334155] sm:text-sm">{activeStep.summary}</p>

              <ul className="space-y-2.5 text-xs leading-relaxed text-[#475569] sm:text-sm">
                {activeStep.bullets.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <CheckCircle2
                      size={15}
                      className="mt-0.5 shrink-0"
                      style={{ color: activeColor.pill }}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              {/* Step screenshot preview */}
              {activeStep.screenshotSrc ? (
                <figure className="overflow-hidden rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE]">
                  <Image
                    src={activeStep.screenshotSrc}
                    alt={activeStep.screenshotAlt ?? activeStep.screenshotCaption}
                    width={1200}
                    height={740}
                    unoptimized
                    className="h-auto w-full object-cover"
                  />
                  <figcaption className="border-t border-[#DCE6F5] bg-white px-3.5 py-2 text-xs font-medium text-[#64748B]">
                    {activeStep.screenshotCaption}
                  </figcaption>
                </figure>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[#BFD4F5] bg-[#F8FAFE] px-4 py-7 text-center">
                  <ImageIcon size={22} className="text-[#94A3B8]" />
                  <span className="mt-2 text-xs font-medium text-[#64748B]">
                    {activeStep.screenshotCaption}
                  </span>
                </div>
              )}
            </div>

            {/* Footer Navigation */}
            <div className="flex items-center justify-between gap-2 border-t border-[#EDF2FA] bg-[#F8FAFE] px-5 py-3.5">
              <button
                type="button"
                disabled={activeIndex === 0}
                onClick={() => setActiveIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev))}
                className="btn-ghost min-h-[36px] bg-white px-3 py-1.5 text-xs disabled:opacity-40"
              >
                <ArrowLeft size={14} /> Bước trước
              </button>

              <div className="flex items-center gap-1.5" aria-hidden="true">
                {steps.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Đi tới bước ${s.stepNumber}`}
                    onClick={() => setActiveIndex(idx)}
                    className={`h-2 rounded-full transition-all ${
                      idx === activeIndex ? 'w-5 bg-[#0B47CF]' : 'w-2 bg-[#CBD5E1] hover:bg-[#94A3B8]'
                    }`}
                  />
                ))}
              </div>

              {activeIndex < steps.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev !== null ? prev + 1 : 0))}
                  className="btn-primary min-h-[36px] px-3.5 py-1.5 text-xs"
                >
                  Bước tiếp <ArrowRight size={14} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveIndex(null)}
                  className="btn-primary min-h-[36px] px-4 py-1.5 text-xs"
                >
                  Đóng
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
