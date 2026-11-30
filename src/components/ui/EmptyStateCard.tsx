'use client';

import Image from 'next/image';
import { Loader2, Plus, Sparkles } from 'lucide-react';
import { IMAGES } from '@/lib/images';

export default function EmptyStateCard({
  title,
  description,
  formulaHint,
  primaryLabel = 'Dán báo giá thật của bạn',
  onPrimaryAction,
  primaryLoading = false,
  secondaryLabel,
  onSecondaryAction,
  secondaryLoading = false,
}: {
  title: string;
  description?: string;
  formulaHint?: string;
  primaryLabel?: string;
  onPrimaryAction?: () => void;
  primaryLoading?: boolean;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  secondaryLoading?: boolean;
}) {
  const hasActions = Boolean(onPrimaryAction || (secondaryLabel && onSecondaryAction));

  return (
    <div className="card flex flex-col items-center justify-center p-8 text-center">
      <Image
        src={IMAGES.empty.baoGia.src}
        alt={IMAGES.empty.baoGia.alt}
        width={IMAGES.empty.baoGia.width}
        height={IMAGES.empty.baoGia.height}
        quality={80}
        className="h-[132px] w-[132px] object-contain"
      />
      <h3 className="mt-3 text-base font-bold text-[#0B1321]">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-[#475569]">{description}</p>}
      {formulaHint && (
        <p className="mt-2 max-w-lg rounded-[10px] bg-[#F5F8FE] px-3 py-2 text-xs text-[#475569]">
          {formulaHint}
        </p>
      )}
      {hasActions && (
        <div className="mt-4 flex flex-wrap justify-center gap-2.5">
          {onPrimaryAction && (
            <button
              type="button"
              className="btn-primary"
              disabled={primaryLoading || secondaryLoading}
              onClick={onPrimaryAction}
            >
              {primaryLoading ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
              {primaryLabel}
            </button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              className="btn-ghost"
              disabled={primaryLoading || secondaryLoading}
              onClick={onSecondaryAction}
            >
              {secondaryLoading ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Sparkles size={15} aria-hidden="true" />
              )}
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
