'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eraser,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  flattenImageWithRedactions,
  normalizeRedactionRect,
  REDACTED_IMAGE_REVIEW_REMINDER,
  REDACTION_LABEL_META,
  type PreparedAttachment,
  type RedactionBox,
  type RedactionLabel,
} from '@/lib/browser-redactor';

export interface RedactorPageInput {
  pageIndex: number;
  dataUrl: string;
}

export interface DocumentRedactorStatus {
  boxCount: number;
  hasFlattenedImage: boolean;
  isFlattenedStale: boolean;
}

export default function DocumentRedactor({
  pages,
  onRedactedReady,
  onStatusChange,
  onClear,
  requireAtLeastOneBox = true,
}: {
  pages: RedactorPageInput[];
  onRedactedReady: (redactedPages: PreparedAttachment[]) => void;
  onStatusChange?: (status: DocumentRedactorStatus) => void;
  onClear: () => void;
  requireAtLeastOneBox?: boolean;
}) {
  const [activePage, setActivePage] = useState(0);
  const [activeLabel, setActiveLabel] = useState<RedactionLabel>('phone');
  const [boxes, setBoxes] = useState<RedactionBox[]>([]);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [flattening, setFlattening] = useState(false);
  const [redactedPreviews, setRedactedPreviews] = useState<string[]>([]);
  const [lastFlattenedSignature, setLastFlattenedSignature] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const canvasWrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const boxesSignature = JSON.stringify(
    boxes.map((b) => [b.pageIndex, b.xPct, b.yPct, b.wPct, b.hPct, b.label])
  );
  const hasEverFlattened = lastFlattenedSignature !== null;
  const isStale = hasEverFlattened && lastFlattenedSignature !== boxesSignature;
  const hasFreshFlat = hasEverFlattened && !isStale && redactedPreviews.length > 0;

  useEffect(() => {
    setActivePage(0);
    setBoxes([]);
    setRedactedPreviews([]);
    setLastFlattenedSignature(null);
    setErr(null);
  }, [pages]);

  useEffect(() => {
    onStatusChangeRef.current?.({
      boxCount: boxes.length,
      hasFlattenedImage: hasEverFlattened && redactedPreviews.length > 0,
      isFlattenedStale: isStale,
    });
  }, [boxes.length, hasEverFlattened, redactedPreviews.length, isStale]);

  const currentPage = pages[activePage];
  const currentBoxes = boxes.filter((b) => b.pageIndex === activePage);

  const getRelPoint = useCallback((clientX: number, clientY: number) => {
    const el = imgRef.current ?? canvasWrapRef.current;
    if (!el) return { x: 0, y: 0, w: 1, h: 1 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.min(rect.width, Math.max(0, clientX - rect.left)),
      y: Math.min(rect.height, Math.max(0, clientY - rect.top)),
      w: Math.max(1, rect.width),
      h: Math.max(1, rect.height),
    };
  }, []);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const pt = getRelPoint(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragBox({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragBox) return;
    const pt = getRelPoint(e.clientX, e.clientY);
    setDragBox((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragBox) return;
    const pt = getRelPoint(e.clientX, e.clientY);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const dx = Math.abs(pt.x - dragBox.startX);
    const dy = Math.abs(pt.y - dragBox.startY);
    if (dx >= 6 && dy >= 6) {
      const box = normalizeRedactionRect({
        startX: dragBox.startX,
        startY: dragBox.startY,
        endX: pt.x,
        endY: pt.y,
        canvasWidth: pt.w,
        canvasHeight: pt.h,
        pageIndex: activePage,
        label: activeLabel,
      });
      setBoxes((prev) => [...prev, box]);
      setErr(null);
    }
    setDragBox(null);
  }

  async function applyRedactionsInBrowser() {
    if (pages.length === 0 || flattening) return;
    if (requireAtLeastOneBox && boxes.length === 0) {
      setErr('Hãy kéo ít nhất 1 vùng che trên ảnh trước khi tạo bản ảnh đã che.');
      return;
    }
    setFlattening(true);
    setErr(null);
    try {
      const prepared: PreparedAttachment[] = [];
      const urls: string[] = [];

      for (const p of pages) {
        const pageBoxes = boxes.filter((b) => b.pageIndex === p.pageIndex);
        const flat = await flattenImageWithRedactions({
          sourceDataUrl: p.dataUrl,
          boxes: pageBoxes,
        });
        urls.push(flat.dataUrl);
        prepared.push({
          mimeType: flat.mimeType,
          base64: flat.base64,
          redactedInBrowser: true,
          redactionBoxCount: pageBoxes.length,
        });
      }

      setRedactedPreviews(urls);
      setLastFlattenedSignature(boxesSignature);
      onRedactedReady(prepared);
    } catch {
      setErr('Không tạo được ảnh đã che trong trình duyệt. Hãy thử tải ảnh khác hoặc nhập tay.');
    }
    setFlattening(false);
  }

  if (!currentPage) return null;

  const dragPreviewStyle = dragBox
    ? {
        left: `${Math.min(dragBox.startX, dragBox.curX)}px`,
        top: `${Math.min(dragBox.startY, dragBox.curY)}px`,
        width: `${Math.abs(dragBox.curX - dragBox.startX)}px`,
        height: `${Math.abs(dragBox.curY - dragBox.startY)}px`,
      }
    : null;

  return (
    <div className="min-w-0 space-y-3 rounded-[14px] border border-[#BFD7FB] bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-2.5">
        <div className="flex min-w-0 items-center gap-2 text-xs font-bold text-[#0B1321]">
          <ShieldAlert size={15} className="shrink-0 text-[#0B47CF]" />
          <span className="leading-snug">Kéo khung che thông tin riêng ngay trên trình duyệt</span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {pages.length > 1 && (
            <div className="flex items-center gap-1 rounded-lg border border-[#DCE6F5] bg-[#F8FAFE] px-1.5 py-0.5 text-xs">
              <button
                type="button"
                disabled={activePage === 0}
                onClick={() => setActivePage((p) => Math.max(0, p - 1))}
                className="whitespace-nowrap rounded px-1.5 py-0.5 font-medium hover:bg-white disabled:opacity-40"
              >
                Trang trước
              </button>
              <span className="num whitespace-nowrap px-1 font-semibold text-[#0B1321]">
                {activePage + 1}/{pages.length}
              </span>
              <button
                type="button"
                disabled={activePage === pages.length - 1}
                onClick={() => setActivePage((p) => Math.min(pages.length - 1, p + 1))}
                className="whitespace-nowrap rounded px-1.5 py-0.5 font-medium hover:bg-white disabled:opacity-40"
              >
                Trang sau
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClear}
            className="whitespace-nowrap text-xs font-semibold text-[#A4202E] hover:underline"
          >
            Bỏ tệp
          </button>
        </div>
      </div>

      {/* Redaction category selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(REDACTION_LABEL_META) as RedactionLabel[]).map((lbl) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setActiveLabel(lbl)}
              className={`rounded-full border px-2.5 py-1 font-semibold transition-colors ${
                activeLabel === lbl
                  ? 'border-[#0B47CF] bg-[#0B47CF] text-white'
                  : 'border-[#DCE6F5] bg-[#F5F8FE] text-[#475569] hover:bg-[#ECF3FE]'
              }`}
            >
              {REDACTION_LABEL_META[lbl]}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={currentBoxes.length === 0}
            onClick={() => {
              const lastIdx = [...boxes].reverse().findIndex((b) => b.pageIndex === activePage);
              if (lastIdx < 0) return;
              const removeAt = boxes.length - 1 - lastIdx;
              setBoxes(boxes.filter((_, idx) => idx !== removeAt));
            }}
            className="inline-flex items-center gap-1 rounded border border-[#DCE6F5] px-2 py-1 font-semibold text-[#475569] disabled:opacity-40"
          >
            <RotateCcw size={12} /> Hoàn tác
          </button>
          <button
            type="button"
            disabled={boxes.length === 0}
            onClick={() => {
              setBoxes([]);
            }}
            className="inline-flex items-center gap-1 rounded border border-[#DCE6F5] px-2 py-1 font-semibold text-[#A4202E] disabled:opacity-40"
          >
            <Eraser size={12} /> Xóa khung
          </button>
        </div>
      </div>

      {/* Interactive Drag-Draw Area — wrapper hugs exact rendered image bounds (no letterboxing shift) */}
      <div className="flex justify-center overflow-hidden rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] p-2">
        <div
          ref={canvasWrapRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="relative w-fit max-w-full select-none overflow-hidden bg-white shadow-sm touch-none cursor-crosshair"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={currentPage.dataUrl}
            alt={`Trang ${activePage + 1} cần che thông tin riêng`}
            draggable={false}
            className="pointer-events-none block h-auto max-h-[420px] w-auto max-w-full"
          />
          {currentBoxes.map((box) => (
            <div
              key={box.id}
              title={`Đã che (${REDACTION_LABEL_META[box.label]})`}
              style={{
                left: `${box.xPct * 100}%`,
                top: `${box.yPct * 100}%`,
                width: `${box.wPct * 100}%`,
                height: `${box.hPct * 100}%`,
              }}
              className="pointer-events-none absolute bg-[#0B1321]"
            />
          ))}
          {dragPreviewStyle && (
            <div
              style={dragPreviewStyle}
              className="pointer-events-none absolute border-2 border-dashed border-[#0B47CF] bg-[#0B1321]/60"
            />
          )}
        </div>
      </div>

      {err && (
        <div className="rounded-lg bg-[#FDECEE] p-2 text-xs font-semibold text-[#A4202E]">{err}</div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-[#475569]">
          Bản gốc chỉ nằm trên trình duyệt của bạn. Số vùng đã che:{' '}
          <b className="num text-[#0B1321]">{boxes.length}</b>.
        </span>
        <button
          type="button"
          disabled={flattening || (requireAtLeastOneBox && boxes.length === 0)}
          onClick={applyRedactionsInBrowser}
          className="btn-primary min-h-[36px] px-3 py-1.5 text-xs disabled:opacity-50"
        >
          <ShieldCheck size={14} />
          {flattening
            ? 'Đang tạo ảnh đã che...'
            : hasEverFlattened
            ? 'Cập nhật lại bản ảnh đã che'
            : 'Áp dụng che & tạo bản sẵn sàng gửi AI'}
        </button>
      </div>

      {isStale && (
        <div
          role="alert"
          className="rounded-[10px] border border-[#F5D487] bg-[#FFFBEB] px-3 py-2 text-xs font-semibold text-[#8A5A00]"
        >
          Vùng che đã thay đổi sau lần tạo ảnh trước. Hãy bấm &quot;Cập nhật lại bản ảnh đã che&quot; trước khi gửi AI.
        </div>
      )}

      {hasFreshFlat && (
        <div className="space-y-2 rounded-[12px] border border-[#15803D]/30 bg-[#E6F6EC] p-2.5 text-xs text-[#15803D]">
          <div className="flex items-center gap-1.5 font-bold">
            <CheckCircle2 size={14} />
            <span>
              Đã tạo {redactedPreviews.length} ảnh phẳng đã che (bản gốc và PDF gốc không rời máy).
            </span>
          </div>
          <p className="rounded-lg border border-[#F5D487] bg-[#FFFBEB] px-2.5 py-1.5 text-[11px] font-medium text-[#8A5A00]">
            {REDACTED_IMAGE_REVIEW_REMINDER}
          </p>
          {redactedPreviews[activePage] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={redactedPreviews[activePage]}
              alt="Xem trước bản ảnh đã che"
              className="mt-1 max-h-48 w-full rounded-lg border border-[#15803D]/25 bg-white object-contain"
            />
          )}
        </div>
      )}
    </div>
  );
}
