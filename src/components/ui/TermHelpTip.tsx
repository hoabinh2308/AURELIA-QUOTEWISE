'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface TermHelpTipProps {
  term: string;
  formula?: string;
  meaning: string;
}

interface TooltipCoords {
  left: number;
  top: number;
  arrowLeft: number;
  placeBelow: boolean;
}

export default function TermHelpTip({ term, formula, meaning }: TermHelpTipProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const tipWidth = Math.min(288, window.innerWidth - 24);
    const measuredHeight = tipRef.current?.offsetHeight ?? 140;
    const margin = 12;

    const idealLeft = rect.left + rect.width / 2 - tipWidth / 2;
    const clampedLeft = Math.max(margin, Math.min(window.innerWidth - tipWidth - margin, idealLeft));
    const arrowLeft = Math.max(14, Math.min(tipWidth - 14, rect.left + rect.width / 2 - clampedLeft));

    const spaceAbove = rect.top - margin;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const placeBelow = spaceAbove < measuredHeight + 12 && spaceBelow > spaceAbove;
    const top = placeBelow
      ? Math.min(window.innerHeight - measuredHeight - margin, rect.bottom + 10)
      : Math.max(margin, rect.top - measuredHeight - 10);

    setCoords({
      left: clampedLeft,
      top,
      arrowLeft,
      placeBelow,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, updatePosition]);

  return (
    <span
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        ref={btnRef}
        type="button"
        aria-label={`Giải thích ${term}`}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="ml-1 inline-flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full border border-[#93B8F4] bg-[#ECF3FE] text-[10px] font-extrabold leading-none text-[#0B47CF] transition-colors hover:border-[#0B47CF] hover:bg-[#0B47CF] hover:text-white"
      >
        ?
      </button>

      {mounted &&
        open &&
        createPortal(
          <span
            ref={tipRef}
            role="tooltip"
            style={
              coords
                ? {
                    position: 'fixed',
                    left: `${coords.left}px`,
                    top: `${coords.top}px`,
                    width: `${Math.min(288, typeof window !== 'undefined' ? window.innerWidth - 24 : 288)}px`,
                    zIndex: 9999,
                  }
                : {
                    position: 'fixed',
                    left: '-9999px',
                    top: '-9999px',
                    width: '288px',
                    zIndex: 9999,
                  }
            }
            className="pointer-events-none rounded-[14px] border border-[#1E3A6E] bg-[#0B1321] p-3.5 text-left font-normal normal-case tracking-normal shadow-[0_14px_32px_rgba(11,19,33,0.32)]"
          >
            <span className="block text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#F3D9A4]">
              {term}
            </span>
            {formula && (
              <span className="mt-2 block rounded-[8px] border-l-2 border-[#60A5FA] bg-white/10 px-2.5 py-1.5 text-[12px] font-bold leading-snug text-white">
                {formula}
              </span>
            )}
            <span className="mt-2 block text-[12px] leading-relaxed text-[#CBD5E1]">
              {meaning}
            </span>
            {coords && (
              <span
                aria-hidden="true"
                style={{ left: `${coords.arrowLeft}px` }}
                className={`absolute h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-[#1E3A6E] bg-[#0B1321] ${
                  coords.placeBelow ? '-top-[5px] border-l border-t' : '-bottom-[5px] border-b border-r'
                }`}
              />
            )}
          </span>,
          document.body
        )}
    </span>
  );
}
