'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  formatShortDateVi,
  type BatchProgressRow,
  type DashboardTimeframe,
} from '@/lib/dashboard-view-model';
import { STARTER_DATA_BUTTON_LABEL } from '@/lib/starter-seed';

interface DashboardBatchProgressProps {
  rows: BatchProgressRow[];
  totalBatchesCount: number;
  timeframe: DashboardTimeframe;
  onResetTimeframe: () => void;
  error?: string | null;
  onRetry?: () => void;
  onSeedStarter?: () => void;
  seedingStarter?: boolean;
}

const STATUS_META = {
  open: {
    label: 'Đang thu thập',
    cls: 'badge-brand',
    icon: Clock,
  },
  negotiating: {
    label: 'Đang đàm phán',
    cls: 'badge-gold',
    icon: MessageSquare,
  },
  selected: {
    label: 'Đã chốt xưởng',
    cls: 'badge-ok',
    icon: CheckCircle2,
  },
  archived: {
    label: 'Đã lưu trữ',
    cls: 'badge bg-[#F5F8FE] text-[#475569]',
    icon: Archive,
  },
} as const;

export default function DashboardBatchProgress({
  rows,
  totalBatchesCount,
  timeframe,
  onResetTimeframe,
  error,
  onRetry,
  onSeedStarter,
  seedingStarter = false,
}: DashboardBatchProgressProps) {
  return (
    <section
      data-tour="db-recent-batches"
      data-has-batches={totalBatchesCount > 0 ? 'true' : 'false'}
      aria-label="Đợt nhập gần đây"
      className="qw-enter qw-dash-card p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#E7EEF9] pb-3.5">
        <h2 className="text-sm font-bold text-[#0B1321] sm:text-[15px]">Đợt nhập gần đây</h2>
        <Link
          href="/cong-viec"
          className="inline-flex min-h-[32px] items-center gap-1 rounded-[8px] px-2 text-xs font-semibold text-[#0B47CF] transition-colors hover:bg-[#ECF3FE]"
        >
          <span>Tất cả</span>
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 flex items-center justify-between gap-3 rounded-[12px] bg-[#FDECEE] px-4 py-3 text-xs font-semibold text-[#A4202E]"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle size={15} aria-hidden="true" />
            {error}
          </span>
          {onRetry && (
            <button type="button" onClick={onRetry} className="btn-ghost min-h-[32px] bg-white px-2.5 py-1 text-xs">
              <RefreshCw size={12} aria-hidden="true" /> Thử lại
            </button>
          )}
        </div>
      ) : totalBatchesCount === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] px-5 py-6 text-center">
          <span className="text-xs font-medium text-[#64748B]">Chưa có đợt nhập nào</span>
          {onSeedStarter ? (
            <button
              type="button"
              data-tour="db-starter-btn"
              disabled={seedingStarter}
              onClick={onSeedStarter}
              className="btn-ghost min-h-[36px] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0B47CF]"
            >
              {seedingStarter ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={14} aria-hidden="true" />
              )}
              <span>{STARTER_DATA_BUTTON_LABEL}</span>
            </button>
          ) : (
            <Link href="/cong-viec" className="btn-primary min-h-[36px] px-3.5 py-1.5 text-xs">
              <span>Mở đợt nhập</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          )}
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-[#F8FAFE] px-5 py-5 text-xs">
          <span className="text-[#475569]">
            Không có đợt nhập trong {timeframe === '7d' ? '7 ngày' : '30 ngày'} qua.
          </span>
          <button
            type="button"
            onClick={onResetTimeframe}
            className="btn-ghost min-h-[34px] px-3 text-xs"
          >
            Xem tất cả
          </button>
        </div>
      ) : (
        <div className="mt-2 divide-y divide-[#E7EEF9]">
          {rows.map((row, idx) => {
            const { batch } = row;
            const st = STATUS_META[batch.status];
            const StatusIcon = st.icon;
            const progressPct = Math.round((row.completedSteps / row.totalSteps) * 100);

            return (
              <Link
                key={batch.id}
                href={`/batches/${batch.id}`}
                data-tour={idx === 0 ? 'db-batch-row' : undefined}
                className="group grid grid-cols-1 items-center gap-3 rounded-[12px] px-2 py-3.5 transition-colors hover:bg-[#F7FAFF] lg:grid-cols-12"
              >
                <div className="min-w-0 lg:col-span-4">
                  <div className="truncate text-sm font-bold text-[#0B1321] group-hover:text-[#0B47CF]">
                    {batch.title}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#475569]">
                    <span>{batch.product_name}</span>
                    <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                    <span className="num font-semibold text-[#0B1321]">
                      {row.requiredQty.toLocaleString('vi-VN')} {batch.unit_label}
                    </span>
                    <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                    <span>{row.quotesCount} báo giá</span>
                  </div>
                </div>

                <div
                  className="lg:col-span-6"
                  aria-label={`Tiến độ ${row.completedSteps}/${row.totalSteps} bước (${progressPct}%)`}
                >
                  <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                    {row.steps.map((step) => (
                      <li
                        key={step.key}
                        className={`flex items-center gap-1 rounded-[8px] px-2 py-1 text-[11px] font-medium ${
                          step.completed
                            ? 'bg-[#ECF3FE] text-[#0B47CF]'
                            : step.current
                              ? 'border border-[#E8D9B8] bg-[#FBF7EE] text-[#856224]'
                              : 'bg-[#F5F8FE] text-[#64748B]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full ${
                            step.completed
                              ? 'bg-[#0B47CF] text-white'
                              : step.current
                                ? 'bg-[#C9A96E] text-white'
                                : 'bg-[#DCE6F5]'
                          }`}
                        >
                          {step.completed ? <Check size={9} strokeWidth={3} /> : null}
                        </span>
                        <span className="truncate">{step.label}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="flex items-center justify-between gap-2 lg:col-span-2 lg:flex-col lg:items-end">
                  <span className={`${st.cls} text-[11px]`}>
                    <StatusIcon size={12} aria-hidden="true" />
                    <span>{st.label}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
                    <Calendar size={12} aria-hidden="true" />
                    <span>{formatShortDateVi(batch.required_delivery_date)}</span>
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
