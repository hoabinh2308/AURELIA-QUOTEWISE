'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { formatVND } from '@/lib/economics-engine';
import {
  formatCompactVND,
  type BatchStatusDistribution,
  type CashDue7DaysSeries,
  type SettledBatchesMarginSeries,
} from '@/lib/dashboard-view-model';
import { SHOW_STATUS_DONUT } from '@/lib/feature-flags';

interface DashboardChartsGridProps {
  cashSeries: CashDue7DaysSeries;
  statusDistribution: BatchStatusDistribution;
  marginSeries: SettledBatchesMarginSeries;
  cashError?: string | null;
  batchesError?: string | null;
  settlementError?: string | null;
  onRetry?: () => void;
}

function ChartCardError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-1 flex-col items-center justify-center rounded-[14px] bg-[#FDECEE] px-4 py-6 text-center"
    >
      <AlertTriangle size={18} className="text-[#A4202E]" aria-hidden="true" />
      <p className="mt-1.5 text-xs font-semibold text-[#A4202E]">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="btn-ghost mt-2.5 min-h-[34px] bg-white px-3 py-1 text-xs"
        >
          <RefreshCw size={13} aria-hidden="true" /> Thử lại
        </button>
      )}
    </div>
  );
}

function MainFinancialChartCard({
  cashSeries,
  marginSeries,
  cashError,
  settlementError,
  onRetry,
}: {
  cashSeries: CashDue7DaysSeries;
  marginSeries: SettledBatchesMarginSeries;
  cashError?: string | null;
  settlementError?: string | null;
  onRetry?: () => void;
}) {
  const [chartTab, setChartTab] = useState<'cash' | 'margin'>('cash');
  const [activeCashIdx, setActiveCashIdx] = useState<number | null>(null);
  const [activeMarginIdx, setActiveMarginIdx] = useState<number | null>(null);

  const defaultCashIdx = cashSeries.days.findIndex((d) => d.amount > 0);
  const displayCashIdx = activeCashIdx ?? (defaultCashIdx >= 0 ? defaultCashIdx : null);
  const activeDay = displayCashIdx !== null ? cashSeries.days[displayCashIdx] : null;

  const displayMarginIdx = activeMarginIdx ?? (marginSeries.points.length > 0 ? 0 : null);
  const activePoint = displayMarginIdx !== null ? marginSeries.points[displayMarginIdx] : null;
  const bestBatchId = marginSeries.points.reduce<string | null>((bestId, p) => {
    if (p.contributionMargin <= 0) return bestId;
    if (!bestId) return p.batchId;
    const prev = marginSeries.points.find((x) => x.batchId === bestId);
    return prev && p.contributionMargin > prev.contributionMargin ? p.batchId : bestId;
  }, null);

  return (
    <article
      className={`qw-dash-card flex flex-col justify-between p-5 ${
        SHOW_STATUS_DONUT ? 'lg:col-span-7' : 'lg:col-span-12'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-[#0B1321] sm:text-[15px]">
          {chartTab === 'cash' ? 'Lịch chi 7 ngày tới' : 'Lãi đóng góp theo lô'}
        </h2>

        <div
          role="tablist"
          aria-label="Chọn biểu đồ tài chính"
          className="inline-flex rounded-[10px] border border-[#DCE6F5] bg-[#F5F8FE] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={chartTab === 'cash'}
            onClick={() => setChartTab('cash')}
            className={`min-h-[30px] rounded-[8px] px-2.5 text-xs font-semibold transition-colors ${
              chartTab === 'cash'
                ? 'bg-white text-[#0B47CF] shadow-sm'
                : 'text-[#475569] hover:text-[#0B1321]'
            }`}
          >
            Lịch chi 7 ngày
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={chartTab === 'margin'}
            onClick={() => setChartTab('margin')}
            className={`min-h-[30px] rounded-[8px] px-2.5 text-xs font-semibold transition-colors ${
              chartTab === 'margin'
                ? 'bg-white text-[#0B47CF] shadow-sm'
                : 'text-[#475569] hover:text-[#0B1321]'
            }`}
          >
            Lãi theo lô
          </button>
        </div>
      </div>

      {chartTab === 'cash' ? (
        cashError ? (
          <div className="mt-4 flex flex-1">
            <ChartCardError message={cashError} onRetry={onRetry} />
          </div>
        ) : !cashSeries.hasData ? (
          <div
            role="img"
            aria-label="Biểu đồ lịch chi 7 ngày tới: chưa có dữ liệu"
            className="mt-4 flex flex-1 flex-col items-center justify-center rounded-[14px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-10 text-center"
          >
            <svg width="44" height="38" viewBox="0 0 52 44" fill="none" aria-hidden="true">
              <rect x="5" y="8" width="42" height="31" rx="6" fill="#FFFFFF" stroke="#BFD4F5" strokeWidth="1.5" />
              <path d="M5 16H47" stroke="#DCE6F5" strokeWidth="1.5" />
              <path d="M16 4V11M36 4V11" stroke="#0B47CF" strokeWidth="1.8" strokeLinecap="round" />
              <rect x="13" y="25" width="6" height="8" rx="2" fill="#ECF3FE" />
              <rect x="23" y="21" width="6" height="12" rx="2" fill="#FBF7EE" stroke="#C9A96E" strokeWidth="1.2" />
              <rect x="33" y="27" width="6" height="6" rx="2" fill="#ECF3FE" />
            </svg>
            <p className="mt-2.5 text-xs font-medium text-[#64748B]">Chưa có dữ liệu</p>
          </div>
        ) : (
          <div className="mt-4 flex flex-1 flex-col justify-between">
            <div
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[#F5F8FE] px-3 py-2 text-xs"
            >
              {activeDay && activeDay.amount > 0 ? (
                <>
                  <span className="font-semibold text-[#0B1321]">{activeDay.fullDateLabel}</span>
                  <span className="num text-[#0B47CF]">
                    {formatVND(activeDay.amount)}{' '}
                    <span className="font-medium text-[#475569]">· {activeDay.count} khoản</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="font-semibold text-[#475569]">Tổng ({cashSeries.totalCount} khoản)</span>
                  <span className="num text-[#0B47CF]">{formatVND(cashSeries.totalAmount)}</span>
                </>
              )}
            </div>

            <div
              role="img"
              aria-label={`Biểu đồ cột lịch chi 7 ngày tới, tổng ${formatVND(cashSeries.totalAmount)}`}
              className="mt-4 flex h-[176px] items-end gap-2 border-b border-[#DCE6F5] pb-2 pt-4"
            >
              {cashSeries.days.map((day, idx) => {
                const ratio = cashSeries.maxAmount > 0 ? day.amount / cashSeries.maxAmount : 0;
                const barPct = day.amount > 0 ? Math.max(12, Math.round(ratio * 100)) : 0;
                const isSelected = displayCashIdx === idx;

                return (
                  <button
                    key={day.ymd}
                    type="button"
                    onMouseEnter={() => setActiveCashIdx(idx)}
                    onFocus={() => setActiveCashIdx(idx)}
                    onMouseLeave={() => setActiveCashIdx(null)}
                    aria-label={`${day.fullDateLabel}: ${day.amount > 0 ? formatVND(day.amount) : 'Chưa có'}`}
                    className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5 rounded-[8px] px-0.5 pt-1 text-center"
                  >
                    <span
                      className={`num text-[11px] leading-none ${
                        day.amount > 0
                          ? isSelected
                            ? 'font-bold text-[#0B47CF]'
                            : 'text-[#475569]'
                          : 'opacity-0'
                      }`}
                    >
                      {day.amount > 0 ? formatCompactVND(day.amount) : ''}
                    </span>

                    <div className="flex h-[120px] w-full items-end justify-center">
                      {day.amount > 0 ? (
                        <div
                          className={`qw-dash-bar-grow w-full max-w-[34px] rounded-t-[8px] transition-colors ${
                            isSelected
                              ? 'bg-[#0B47CF] ring-2 ring-[#C9A96E]/60'
                              : 'bg-[#3D7DE7] group-hover:bg-[#0B47CF]'
                          }`}
                          style={{
                            height: `${barPct}%`,
                            animationDelay: `${idx * 25}ms`,
                          }}
                        />
                      ) : (
                        <div className="h-[3px] w-full max-w-[20px] rounded-full bg-[#E8EFFA]" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-2 grid grid-cols-8 gap-1 text-center">
              {cashSeries.days.map((day, idx) => (
                <div
                  key={`lbl-${day.ymd}`}
                  className={`num truncate text-[11px] font-medium ${
                    displayCashIdx === idx ? 'font-bold text-[#0B47CF]' : 'text-[#475569]'
                  }`}
                >
                  {idx === 0 ? (
                    'Nay'
                  ) : (
                    <>
                      <span className="sm:hidden">{day.ymd.slice(8, 10)}</span>
                      <span className="hidden sm:inline">{day.shortLabel}</span>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )
      ) : settlementError ? (
        <div className="mt-4 flex flex-1">
          <ChartCardError message={settlementError} onRetry={onRetry} />
        </div>
      ) : !marginSeries.hasData ? (
        <div
          role="img"
          aria-label="Biểu đồ lãi theo lô: chưa có dữ liệu"
          className="mt-4 flex flex-1 flex-col items-center justify-center rounded-[14px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-10 text-center"
        >
          <svg width="44" height="38" viewBox="0 0 52 44" fill="none" aria-hidden="true">
            <path d="M6 36H46" stroke="#DCE6F5" strokeWidth="1.6" strokeLinecap="round" />
            <rect x="11" y="22" width="7" height="14" rx="2.5" fill="#ECF3FE" />
            <rect x="22.5" y="14" width="7" height="22" rx="2.5" fill="#FBF7EE" stroke="#C9A96E" strokeWidth="1.3" />
            <rect x="34" y="19" width="7" height="17" rx="2.5" fill="#ECF3FE" />
          </svg>
          <p className="mt-2.5 text-xs font-medium text-[#64748B]">Chưa có dữ liệu</p>
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col justify-between">
          {activePoint && (
            <div
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[#F5F8FE] px-3 py-2 text-xs"
            >
              <span className="min-w-0 truncate font-semibold text-[#0B1321]" title={activePoint.batchTitle}>
                {activePoint.batchTitle}
              </span>
              <span
                className={`num shrink-0 ${
                  activePoint.contributionMargin >= 0 ? 'text-[#126B33]' : 'text-[#A4202E]'
                }`}
              >
                {activePoint.contributionMargin >= 0 ? 'Lãi +' : 'Lỗ '}
                {formatVND(activePoint.contributionMargin)}
              </span>
            </div>
          )}

          <div
            role="img"
            aria-label={`Biểu đồ lãi đóng góp của ${marginSeries.points.length} lô đã quyết toán`}
            className="mt-4 flex h-[176px] items-end gap-3 border-b border-[#DCE6F5] pb-2 pt-4"
          >
            {marginSeries.points.map((point, idx) => {
              const absVal = Math.abs(point.contributionMargin);
              const pct =
                marginSeries.maxAbsMargin > 0
                  ? Math.max(14, Math.round((absVal / marginSeries.maxAbsMargin) * 100))
                  : 14;
              const isPositive = point.contributionMargin >= 0;
              const isBest = point.batchId === bestBatchId;

              return (
                <Link
                  key={point.batchId}
                  href={`/batches/${point.batchId}?tab=settlement`}
                  onMouseEnter={() => setActiveMarginIdx(idx)}
                  onFocus={() => setActiveMarginIdx(idx)}
                  onMouseLeave={() => setActiveMarginIdx(null)}
                  aria-label={`${point.batchTitle}: ${formatVND(point.contributionMargin)}`}
                  className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5 rounded-[8px] px-1 text-center"
                >
                  <span
                    className={`num text-[11px] leading-none ${
                      isPositive ? 'text-[#126B33]' : 'text-[#A4202E]'
                    }`}
                  >
                    {isPositive ? '+' : ''}
                    {formatCompactVND(point.contributionMargin)}
                  </span>
                  <div className="flex h-[120px] w-full items-end justify-center">
                    <div
                      className={`qw-dash-bar-grow relative w-full max-w-[40px] rounded-t-[8px] transition-all ${
                        isPositive
                          ? isBest
                            ? 'bg-[#15803D] ring-2 ring-[#C9A96E]/70'
                            : 'bg-[#2E9E5B] group-hover:bg-[#15803D]'
                          : 'bg-[#C82838] group-hover:bg-[#A4202E]'
                      }`}
                      style={{ height: `${pct}%`, animationDelay: `${idx * 35}ms` }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>

          <div
            className="mt-2 grid gap-2 text-center"
            style={{ gridTemplateColumns: `repeat(${marginSeries.points.length}, minmax(0, 1fr))` }}
          >
            {marginSeries.points.map((point, idx) => (
              <div
                key={`lbl-${point.batchId}`}
                title={point.batchTitle}
                className={`truncate text-[11px] font-medium ${
                  displayMarginIdx === idx ? 'font-bold text-[#0B1321]' : 'text-[#475569]'
                }`}
              >
                {point.shortTitle}
              </div>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

function StatusDonutCard({
  distribution,
  error,
  onRetry,
}: {
  distribution: BatchStatusDistribution;
  error?: string | null;
  onRetry?: () => void;
}) {
  const [hoveredStatus, setHoveredStatus] = useState<string | null>(null);
  const activeSeg = distribution.segments.find((s) => s.status === hoveredStatus) ?? null;

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let cumulativeRatio = 0;

  return (
    <article className="qw-dash-card flex flex-col justify-between p-5 lg:col-span-5">
      <h2 className="text-sm font-bold text-[#0B1321] sm:text-[15px]">Trạng thái đợt nhập</h2>

      {error ? (
        <div className="mt-4 flex flex-1">
          <ChartCardError message={error} onRetry={onRetry} />
        </div>
      ) : !distribution.hasData ? (
        <div
          role="img"
          aria-label="Biểu đồ trạng thái đợt nhập: chưa có dữ liệu"
          className="mt-4 flex flex-1 flex-col items-center justify-center rounded-[14px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-10 text-center"
        >
          <svg width="46" height="46" viewBox="0 0 54 54" fill="none" aria-hidden="true">
            <circle cx="27" cy="27" r="20" stroke="#DCE6F5" strokeWidth="6" strokeDasharray="8 6" />
            <circle cx="27" cy="27" r="6" fill="#FBF7EE" stroke="#C9A96E" strokeWidth="1.5" />
          </svg>
          <p className="mt-2.5 text-xs font-medium text-[#64748B]">Chưa có dữ liệu</p>
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col items-center justify-center gap-5 sm:flex-row">
          <div className="relative flex shrink-0 items-center justify-center">
            <svg
              width="144"
              height="144"
              viewBox="0 0 144 144"
              role="img"
              aria-label={`Biểu đồ trạng thái đợt nhập: tổng ${distribution.total} đợt`}
              className="qw-dash-donut-draw -rotate-90"
            >
              <circle cx="72" cy="72" r={radius} fill="none" stroke="#EDF2FA" strokeWidth="17" />
              {distribution.segments.map((seg) => {
                const segRatio = seg.count / distribution.total;
                const dashLen = segRatio * circumference;
                const gap = distribution.segments.length > 1 ? 3 : 0;
                const strokeDasharray = `${Math.max(0, dashLen - gap)} ${circumference}`;
                const strokeDashoffset = -(cumulativeRatio * circumference);
                cumulativeRatio += segRatio;
                const isActive = hoveredStatus === seg.status;

                return (
                  <circle
                    key={seg.status}
                    cx="72"
                    cy="72"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isActive ? 20 : 17}
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="butt"
                    className="cursor-pointer transition-all duration-150"
                    onMouseEnter={() => setHoveredStatus(seg.status)}
                    onMouseLeave={() => setHoveredStatus(null)}
                  />
                );
              })}
            </svg>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="num text-[22px] leading-none text-[#0B1321]">
                {activeSeg ? `${activeSeg.percentage}%` : distribution.total}
              </span>
              <span className="mt-1 max-w-[84px] truncate text-[11px] font-medium text-[#475569]">
                {activeSeg ? activeSeg.label : 'đợt'}
              </span>
            </div>
          </div>

          <ul className="w-full flex-1 space-y-1.5" aria-label="Chú thích trạng thái đợt nhập">
            {distribution.segments.map((seg) => {
              const isActive = hoveredStatus === seg.status;
              return (
                <li key={seg.status}>
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onMouseEnter={() => setHoveredStatus(seg.status)}
                    onFocus={() => setHoveredStatus(seg.status)}
                    onMouseLeave={() => setHoveredStatus(null)}
                    onBlur={() => setHoveredStatus(null)}
                    className={`flex min-h-[36px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-1 text-left text-xs transition-colors ${
                      isActive ? 'bg-[#F5F8FE]' : 'hover:bg-[#F8FAFE]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-[#334155]">{seg.label}</span>
                    </span>
                    <span className="num shrink-0 text-xs text-[#0B1321]">
                      {seg.count}{' '}
                      <span className="font-medium text-[#64748B]">({seg.percentage}%)</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </article>
  );
}

export default function DashboardChartsGrid({
  cashSeries,
  statusDistribution,
  marginSeries,
  cashError,
  batchesError,
  settlementError,
  onRetry,
}: DashboardChartsGridProps) {
  return (
    <section
      data-tour="db-charts"
      aria-label="Biểu đồ tổng quan"
      className="qw-enter grid grid-cols-1 gap-5 lg:grid-cols-12"
    >
      <MainFinancialChartCard
        cashSeries={cashSeries}
        marginSeries={marginSeries}
        cashError={cashError}
        settlementError={settlementError}
        onRetry={onRetry}
      />
      {SHOW_STATUS_DONUT && (
        <StatusDonutCard
          distribution={statusDistribution}
          error={batchesError}
          onRetry={onRetry}
        />
      )}
    </section>
  );
}
