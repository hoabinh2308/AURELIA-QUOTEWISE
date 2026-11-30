'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Compass, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  isUserProfilesTableKnownMissing,
  markUserProfilesUnavailable,
  mergeLocalProfile,
} from '@/lib/local-profile-store';
import {
  computeNextTourProgress,
  computeTourPopoverPosition,
  findTourTargetElement,
  hasBlockingOverlayInDom,
  resolveTourStep,
  TOUR_STEPS_BY_SCREEN,
  type TourProgressMap,
  type TourRectBox,
  type TourScreenKey,
} from '@/lib/tour-steps';

export default function GuidedTour({
  screenKey,
  userId,
  tourProgress,
  onProgressUpdated,
  paused = false,
}: {
  screenKey: TourScreenKey | null;
  userId: string | null;
  tourProgress: TourProgressMap;
  onProgressUpdated: (next: TourProgressMap) => void;
  paused?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [targetRect, setTargetRect] = useState<TourRectBox | null>(null);
  const [avoidRect, setAvoidRect] = useState<TourRectBox | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1280, h: 800 });
  const [overlayPaused, setOverlayPaused] = useState<boolean>(() =>
    typeof document !== 'undefined' ? hasBlockingOverlayInDom(document) : false
  );
  const [sampleOfferInDom, setSampleOfferInDom] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? Boolean(document.querySelector('[data-tour="db-starter-btn"]'))
      : false
  );
  const [hasBatchesInDom, setHasBatchesInDom] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.querySelector('[data-tour="db-recent-batches"]')?.getAttribute('data-has-batches') === 'true'
      : false
  );

  const steps = screenKey ? TOUR_STEPS_BY_SCREEN[screenKey] : null;
  const screenState = screenKey ? tourProgress[screenKey] : undefined;
  const isActive = Boolean(
    screenKey &&
      userId &&
      steps &&
      steps.length > 0 &&
      !screenState?.completed &&
      !screenState?.skipped
  );

  // Theo dõi DOM để tự tạm dừng ngay khi có modal, ngăn kéo hoặc popover mở (BatchFormModal, QuoteExtractionDrawer, menu...)
  // Đồng thời nhận biết nút trải nghiệm đầu tiên có đang hiện trên Dashboard hay không để cập nhật chữ bước 1.
  useEffect(() => {
    if (typeof document === 'undefined' || !isActive) {
      setOverlayPaused(false);
      return;
    }

    const syncDomState = () => {
      const blocked = hasBlockingOverlayInDom(document);
      setOverlayPaused((prev) => (prev === blocked ? prev : blocked));
      if (screenKey === 'dashboard') {
        const hasSampleBtn = Boolean(document.querySelector('[data-tour="db-starter-btn"]'));
        setSampleOfferInDom((prev) => (prev === hasSampleBtn ? prev : hasSampleBtn));
        const hasBatches =
          document.querySelector('[data-tour="db-recent-batches"]')?.getAttribute('data-has-batches') ===
          'true';
        setHasBatchesInDom((prev) => (prev === hasBatches ? prev : hasBatches));
      }
    };

    syncDomState();

    const observer = new MutationObserver(syncDomState);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'role',
        'aria-modal',
        'aria-hidden',
        'data-tour-overlay',
        'data-tour',
        'data-has-batches',
      ],
    });

    return () => {
      observer.disconnect();
    };
  }, [isActive, screenKey]);

  const isPaused = paused || overlayPaused;
  const isVisible = isActive && !isPaused;

  const stepIndex =
    steps && steps.length > 0
      ? Math.min(Math.max(0, screenState?.currentStep ?? 0), steps.length - 1)
      : 0;
  const rawCurrent = isVisible && steps ? steps[stepIndex] : null;
  const current = resolveTourStep(screenKey, rawCurrent, {
    sampleOfferVisible: sampleOfferInDom,
    hasBatches: hasBatchesInDom,
  });
  const isLastStep = Boolean(steps && stepIndex >= steps.length - 1);

  const measureTarget = useCallback(
    (shouldScroll = false) => {
      if (typeof window === 'undefined' || !current) {
        setTargetRect(null);
        return;
      }
      setViewport({ w: window.innerWidth, h: window.innerHeight });

      const el = findTourTargetElement(current, document);
      if (!el) {
        setTargetRect(null);
        return;
      }

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setTargetRect(null);
        return;
      }

      if (shouldScroll) {
        const outOfView = rect.top < 84 || rect.bottom > window.innerHeight - 160;
        if (outOfView) {
          const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'center',
            inline: 'nearest',
          });
        }
      }

      const nextRect = el.getBoundingClientRect();
      setTargetRect({
        top: nextRect.top,
        left: nextRect.left,
        width: nextRect.width,
        height: nextRect.height,
      });

      if (screenKey === 'dashboard' && current.targetSelector !== '[data-tour="db-kpis"]') {
        const kpiEl = document.querySelector<HTMLElement>('[data-tour="db-kpis"]');
        if (kpiEl) {
          const kr = kpiEl.getBoundingClientRect();
          setAvoidRect(
            kr.width > 0 && kr.height > 0
              ? { top: kr.top, left: kr.left, width: kr.width, height: kr.height }
              : null
          );
        } else {
          setAvoidRect(null);
        }
      } else {
        setAvoidRect(null);
      }
    },
    [current, screenKey]
  );

  useEffect(() => {
    if (!isVisible || !current) {
      setTargetRect(null);
      return;
    }

    // Đo vị trí ngay và đo lại ngắn sau khi nội dung bất đồng bộ render xong
    measureTarget(true);
    const t1 = window.setTimeout(() => measureTarget(true), 180);
    const t2 = window.setTimeout(() => measureTarget(false), 550);
    const t3 = window.setTimeout(() => measureTarget(false), 1100);

    const onReposition = () => measureTarget(false);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);

    const observer = new MutationObserver(() => measureTarget(false));
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      observer.disconnect();
    };
  }, [isVisible, current, measureTarget]);

  const applyAction = useCallback(
    async (action: 'next' | 'complete' | 'skip') => {
      if (!screenKey || !userId || !steps || saving) return;
      setSaving(true);
      const nextProgress = computeNextTourProgress(tourProgress, screenKey, action, steps.length);
      onProgressUpdated(nextProgress);
      mergeLocalProfile(userId, { tour_progress: nextProgress });

      if (!isUserProfilesTableKnownMissing()) {
        const { error } = await createClient()
          .from('user_profiles')
          .upsert(
            {
              user_id: userId,
              tour_progress: nextProgress,
            },
            { onConflict: 'user_id' }
          );
        if (error) markUserProfilesUnavailable(error);
      }
      setSaving(false);
    },
    [screenKey, userId, steps, saving, tourProgress, onProgressUpdated]
  );

  useEffect(() => {
    if (!isVisible) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        void applyAction('skip');
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isVisible, applyAction]);

  if (!isVisible || !current || !steps) return null;

  // Tính vị trí popover ở dưới hoặc cạnh phần tử spotlight, tránh che hàng thẻ KPI và không tràn khung nhìn
  const popWidth = Math.min(380, Math.max(270, viewport.w - 32));
  const estPopHeight = 265;
  const pad = 6;
  const {
    placement,
    top: popTop,
    left: popLeft,
    arrowLeft,
    arrowTop,
  } = computeTourPopoverPosition({
    targetRect,
    avoidRect,
    viewport,
    popWidth,
    popHeight: estPopHeight,
  });

  return (
    <div
      data-guided-tour-root="true"
      className="fixed inset-0 z-40 pointer-events-none"
      aria-live="polite"
    >
      {/* Khung spotlight quanh phần tử đang hướng dẫn */}
      {targetRect ? (
        <div
          aria-hidden="true"
          className="fixed rounded-[14px] ring-2 ring-[#0B47CF] ring-offset-2 ring-offset-white transition-all duration-200"
          style={{
            top: Math.max(4, targetRect.top - pad),
            left: Math.max(4, targetRect.left - pad),
            width: targetRect.width + pad * 2,
            height: targetRect.height + pad * 2,
            boxShadow: '0 0 0 9999px rgba(11, 19, 33, 0.32)',
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-[#0B1321]/25 transition-opacity duration-200"
        />
      )}

      {/* Thẻ hướng dẫn 3 phần: Việc bạn làm / Nhập gì / Kết quả nghĩa là gì */}
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Hướng dẫn tương tác từng bước"
        className="pointer-events-auto fixed rounded-[18px] border border-[#BFD4F5] bg-white p-4 shadow-drawer transition-all duration-200"
        style={{
          top: popTop,
          left: popLeft,
          width: popWidth,
        }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[3px] rounded-t-[18px] bg-gradient-to-r from-[#0B47CF] via-[#C9A96E] to-[#3D7DE7]"
        />

        {placement === 'bottom' && (
          <div
            aria-hidden="true"
            className="absolute -top-[7px] h-3.5 w-3.5 rotate-45 border-l border-t border-[#BFD4F5] bg-white"
            style={{ left: arrowLeft - 7 }}
          />
        )}
        {placement === 'top' && (
          <div
            aria-hidden="true"
            className="absolute -bottom-[7px] h-3.5 w-3.5 rotate-45 border-b border-r border-[#BFD4F5] bg-white"
            style={{ left: arrowLeft - 7 }}
          />
        )}
        {placement === 'left' && (
          <div
            aria-hidden="true"
            className="absolute -right-[7px] h-3.5 w-3.5 rotate-45 border-r border-t border-[#BFD4F5] bg-white"
            style={{ top: arrowTop - 7 }}
          />
        )}
        {placement === 'right' && (
          <div
            aria-hidden="true"
            className="absolute -left-[7px] h-3.5 w-3.5 rotate-45 border-b border-l border-[#BFD4F5] bg-white"
            style={{ top: arrowTop - 7 }}
          />
        )}

        {/* Header Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#ECF3FE] px-2.5 py-0.5 text-[11px] font-bold text-[#0B47CF]">
            <Compass size={12} aria-hidden="true" />
            <span>
              Hướng dẫn · {stepIndex + 1}/{steps.length}
            </span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => applyAction('skip')}
            aria-label="Đóng hướng dẫn"
            className="rounded-lg p-1 text-[#64748B] transition-colors hover:bg-[#F5F8FE] hover:text-[#0B1321]"
          >
            <X size={15} />
          </button>
        </div>

        {/* Nội dung 3 phần rõ ràng */}
        <h3 className="mt-2.5 text-sm font-bold leading-snug text-[#0B1321]">{current.title}</h3>
        <div className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#475569]">
          <p>
            <span className="font-bold text-[#0B1321]">Việc bạn làm:</span> {current.whatYouDo}
          </p>
          <p>
            <span className="font-bold text-[#0B1321]">Nhập gì:</span> {current.whatToEnter}
          </p>
          <p>
            <span className="font-bold text-[#0B1321]">Kết quả nghĩa là gì:</span> {current.resultMeaning}
          </p>
        </div>

        {/* Step Dots + Actions */}
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[#EDF2FA] pt-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {steps.map((s, idx) => (
              <span
                key={s.id}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'w-4 bg-[#0B47CF]'
                    : idx < stepIndex
                      ? 'w-1.5 bg-[#C9A96E]'
                      : 'w-1.5 bg-[#DCE6F5]'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => applyAction('skip')}
              className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#64748B] transition-colors hover:bg-[#F5F8FE] hover:text-[#0B1321]"
            >
              Bỏ qua
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => applyAction(isLastStep ? 'complete' : 'next')}
              className="btn-primary min-h-[34px] px-3 py-1.5 text-xs"
            >
              <span>{isLastStep ? 'Hoàn tất' : 'Tiếp theo'}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
