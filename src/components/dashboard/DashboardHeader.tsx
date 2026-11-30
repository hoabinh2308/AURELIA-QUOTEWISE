'use client';

import Link from 'next/link';
import { ArrowRight, Briefcase, CalendarRange } from 'lucide-react';
import type { DashboardTimeframe } from '@/lib/dashboard-view-model';

interface DashboardHeaderProps {
  shopLabel: string;
  timeframe: DashboardTimeframe;
  onTimeframeChange: (next: DashboardTimeframe) => void;
  hasAnyData: boolean;
}

const TIMEFRAME_OPTIONS: Array<{ value: DashboardTimeframe; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' },
];

export default function DashboardHeader({
  shopLabel,
  timeframe,
  onTimeframeChange,
  hasAnyData,
}: DashboardHeaderProps) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <div
          aria-hidden="true"
          className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-[#E8D9B8] bg-[#FBF7EE] sm:flex"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 28 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M8.5 5.5H19.5L24 11.2L14 23L4 11.2L8.5 5.5Z"
              stroke="#0B47CF"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M4.5 11.2H23.5" stroke="#C9A96E" strokeWidth="1.5" strokeLinecap="round" />
            <path
              d="M14 5.5L11 11.2L14 22.5L17 11.2L14 5.5Z"
              stroke="#C9A96E"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <h1 className="truncate text-[22px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#0B1321] sm:text-[26px]">
          Xin chào, {shopLabel || 'Chủ shop'}
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {hasAnyData && (
          <div
            role="group"
            aria-label="Lọc theo khung thời gian"
            className="inline-flex min-h-[40px] items-center rounded-[12px] border border-[#DCE6F5] bg-white p-1"
          >
            <span className="hidden items-center px-2 text-[#64748B] sm:inline-flex" aria-hidden="true">
              <CalendarRange size={14} />
            </span>
            {TIMEFRAME_OPTIONS.map((opt) => {
              const active = timeframe === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onTimeframeChange(opt.value)}
                  className={`min-h-[30px] rounded-[8px] px-2.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#ECF3FE] text-[#0B47CF]'
                      : 'text-[#475569] hover:text-[#0B1321]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        <Link href="/cong-viec" data-tour="db-open-batch" className="btn-primary shrink-0">
          <Briefcase size={15} aria-hidden="true" />
          <span>Mở đợt nhập</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
