'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  Receipt,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { formatVND } from '@/lib/economics-engine';
import { formatCompactVND } from '@/lib/dashboard-view-model';

export type KpiTone = 'brand' | 'gold' | 'ok' | 'warn' | 'danger' | 'neutral';

export interface DashboardKpiCardItem {
  id: string;
  title: string;
  href: string;
  iconKey: 'cash' | 'shipping' | 'reconcile' | 'confirm' | 'margin';
  numericValue: number | null;
  valueFormat: 'currency' | 'count';
  emptyLabel: string;
  statusTag: string | null;
  metaText: string | null;
  tone: KpiTone;
  tier?: 'primary' | 'secondary';
}

interface DashboardKpiStripProps {
  items: DashboardKpiCardItem[];
}

function useAnimatedValue(target: number | null): number | null {
  const [display, setDisplay] = useState<number | null>(target);
  const animatedOnceRef = useRef(false);

  useEffect(() => {
    if (target === null) {
      setDisplay(null);
      return;
    }

    if (animatedOnceRef.current) {
      setDisplay(target);
      return;
    }

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduceMotion || target === 0) {
      animatedOnceRef.current = true;
      setDisplay(target);
      return;
    }

    animatedOnceRef.current = true;
    const duration = 320;
    const start = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(target * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplay(target);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [target]);

  return display;
}

const TONE_STYLES: Record<
  KpiTone,
  {
    iconWrap: string;
    valueText: string;
    pill: string;
    accentBar: string;
  }
> = {
  brand: {
    iconWrap: 'bg-[#ECF3FE] text-[#0B47CF]',
    valueText: 'text-[#0B47CF]',
    pill: 'bg-[#ECF3FE] text-[#0B47CF]',
    accentBar: 'bg-[#0B47CF]',
  },
  gold: {
    iconWrap: 'bg-[#FBF7EE] text-[#856224] border border-[#E8D9B8]',
    valueText: 'text-[#0B1321]',
    pill: 'bg-[#FBF7EE] text-[#856224] border border-[#E8D9B8]',
    accentBar: 'bg-[#C9A96E]',
  },
  ok: {
    iconWrap: 'bg-[#E6F6EC] text-[#126B33]',
    valueText: 'text-[#126B33]',
    pill: 'bg-[#E6F6EC] text-[#126B33]',
    accentBar: 'bg-[#15803D]',
  },
  warn: {
    iconWrap: 'bg-[#FFF4DB] text-[#8A5A00]',
    valueText: 'text-[#8A5A00]',
    pill: 'bg-[#FFF4DB] text-[#8A5A00]',
    accentBar: 'bg-[#D9820B]',
  },
  danger: {
    iconWrap: 'bg-[#FDECEE] text-[#A4202E]',
    valueText: 'text-[#A4202E]',
    pill: 'bg-[#FDECEE] text-[#A4202E]',
    accentBar: 'bg-[#C82838]',
  },
  neutral: {
    iconWrap: 'bg-[#F5F8FE] text-[#64748B]',
    valueText: 'text-[#475569]',
    pill: 'bg-[#F5F8FE] text-[#475569]',
    accentBar: 'bg-[#DCE6F5]',
  },
};

function KpiIcon({ iconKey, size = 18 }: { iconKey: DashboardKpiCardItem['iconKey']; size?: number }) {
  switch (iconKey) {
    case 'cash':
      return <Banknote size={size} aria-hidden="true" />;
    case 'shipping':
      return <Truck size={size} aria-hidden="true" />;
    case 'reconcile':
      return <ShieldAlert size={size} aria-hidden="true" />;
    case 'confirm':
      return <Clock size={size} aria-hidden="true" />;
    case 'margin':
      return <Receipt size={size} aria-hidden="true" />;
  }
}

function StatusMiniIcon({ tone }: { tone: KpiTone }) {
  if (tone === 'danger') return <AlertCircle size={12} aria-hidden="true" />;
  if (tone === 'warn') return <Clock size={12} aria-hidden="true" />;
  if (tone === 'ok') return <CheckCircle2 size={12} aria-hidden="true" />;
  return null;
}

function PrimaryMoneyCard({ item }: { item: DashboardKpiCardItem }) {
  const animated = useAnimatedValue(item.numericValue);
  const style = TONE_STYLES[item.tone];
  const hasNumeric = item.numericValue !== null && animated !== null;

  const formattedValue = hasNumeric ? formatCompactVND(animated) : item.emptyLabel;
  const fullTitleTooltip =
    item.numericValue !== null && item.valueFormat === 'currency'
      ? formatVND(item.numericValue)
      : undefined;

  return (
    <Link
      href={item.href}
      aria-label={`${item.title}: ${fullTitleTooltip ?? formattedValue}`}
      className="qw-dash-card-interactive group relative flex items-center justify-between gap-4 overflow-hidden px-5 py-5 sm:px-6"
    >
      <div
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-[2px] ${style.accentBar} opacity-80`}
      />

      <div className="min-w-0">
        <h2 className="text-xs font-semibold text-[#475569] sm:text-sm">{item.title}</h2>
        <div className="mt-2 flex flex-wrap items-baseline gap-2.5" title={fullTitleTooltip}>
          {hasNumeric ? (
            <span className={`num text-[26px] leading-tight sm:text-[30px] ${style.valueText}`}>
              {formattedValue}
            </span>
          ) : (
            <span className="text-sm font-semibold text-[#64748B]">{item.emptyLabel}</span>
          )}
          {item.statusTag && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${style.pill}`}
            >
              <StatusMiniIcon tone={item.tone} />
              <span>{item.statusTag}</span>
            </span>
          )}
        </div>
        {item.metaText && (
          <p className="mt-1.5 truncate text-xs text-[#64748B]">{item.metaText}</p>
        )}
      </div>

      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] transition-transform duration-150 group-hover:scale-105 ${style.iconWrap}`}
      >
        <KpiIcon iconKey={item.iconKey} size={20} />
      </span>
    </Link>
  );
}

function SecondaryCounterCard({ item }: { item: DashboardKpiCardItem }) {
  const animated = useAnimatedValue(item.numericValue);
  const style = TONE_STYLES[item.tone];
  const hasNumeric = item.numericValue !== null && animated !== null;

  return (
    <Link
      href={item.href}
      aria-label={`${item.title}: ${hasNumeric ? animated : item.emptyLabel}`}
      className="qw-dash-card-interactive group flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] ${style.iconWrap}`}
        >
          <KpiIcon iconKey={item.iconKey} size={17} />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-xs font-semibold text-[#475569]">{item.title}</h2>
          <div className="mt-0.5">
            {hasNumeric ? (
              <span className={`num text-lg leading-tight ${style.valueText}`}>
                {animated.toLocaleString('vi-VN')}
              </span>
            ) : (
              <span className="text-xs font-medium text-[#64748B]">{item.emptyLabel}</span>
            )}
          </div>
        </div>
      </div>

      {item.statusTag && (
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${style.pill}`}
        >
          <StatusMiniIcon tone={item.tone} />
          <span>{item.statusTag}</span>
        </span>
      )}
    </Link>
  );
}

export default function DashboardKpiStrip({ items }: DashboardKpiStripProps) {
  const primaryItems = items.filter((i) => i.tier === 'primary');
  const secondaryItems = items.filter((i) => i.tier !== 'primary');

  return (
    <section data-tour="db-kpis" aria-label="Chỉ số tổng quan" className="qw-enter space-y-3.5">
      {primaryItems.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {primaryItems.map((item) => (
            <PrimaryMoneyCard key={item.id} item={item} />
          ))}
        </div>
      )}

      {secondaryItems.length > 0 && (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          {secondaryItems.map((item) => (
            <SecondaryCounterCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}
