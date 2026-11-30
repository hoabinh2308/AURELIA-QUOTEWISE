'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Image as ImageIcon,
  PencilLine,
  Trash2,
} from 'lucide-react';
import type { Batch, Quote } from '@/types/database';
import { formatVND } from '@/lib/economics-engine';
import { formatCompactVND } from '@/lib/dashboard-view-model';

export function missingLabels(q: Quote): string[] {
  const m: string[] = [];
  if (q.shipping_status === 'unconfirmed') m.push('phí giao');
  if (q.vat_status === 'unconfirmed') m.push('VAT');
  if (q.deposit_percent !== null && q.deposit_base === 'unconfirmed') m.push('cơ sở cọc');
  if (q.delivery_status === 'unconfirmed') m.push('ngày giao');
  return m;
}

export default function UnassignedQuotesList({
  quotes,
  batches,
  onAssign,
  onReview,
  onDelete,
}: {
  quotes: Quote[];
  batches: Batch[];
  onAssign: (quoteId: string, batchId: string) => void;
  onReview: (q: Quote) => void;
  onDelete?: (q: Quote) => void;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {quotes.map((q) => {
        const miss = missingLabels(q);
        const riskCount = q.commercial_risk_flags?.length ?? 0;
        const needsCheck = !q.is_reviewed_by_user || miss.length > 0;

        return (
          <article
            key={q.id}
            className="qw-dash-card-interactive flex flex-col justify-between p-5"
          >
            <div className="space-y-3.5">
              {/* Top Row: Supplier + Source Chip */}
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <h3 className="truncate text-[15px] font-bold text-[#0B1321]">
                    {q.supplier_name}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[#475569]">
                    {q.quoted_item_name ?? 'Chưa rõ mặt hàng'}
                    {q.quoted_unit ? ` · ${q.quoted_unit}` : ''}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-[9px] border border-[#DCE6F5] bg-[#F8FAFE] px-2.5 py-1 text-[11px] font-semibold text-[#475569]">
                  {q.source_type === 'file' ? (
                    <ImageIcon size={13} className="text-[#0B47CF]" />
                  ) : (
                    <FileText size={13} className="text-[#0B47CF]" />
                  )}
                  {q.source_type === 'file'
                    ? 'Ảnh/PDF'
                    : q.source_type === 'text'
                      ? 'Tin nhắn'
                      : 'Nhập tay'}
                </span>
              </div>

              {/* Price Strip */}
              <div className="flex items-baseline justify-between rounded-[12px] bg-[#F5F8FE] px-3.5 py-2.5">
                <span className="text-xs font-medium text-[#475569]">Đơn giá chào</span>
                <span
                  className="num text-base text-[#0B1321]"
                  title={q.unit_price !== null ? formatVND(q.unit_price) : undefined}
                >
                  {q.unit_price !== null ? formatCompactVND(q.unit_price) : 'Chưa có đơn giá'}
                </span>
              </div>

              {/* Concise Status Summary (max 2 pills — no badge soup) */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {needsCheck ? (
                    <span className="badge-warn text-[11px]">
                      <Clock size={12} />
                      {miss.length > 0 ? `Cần rõ ${miss.length} mục` : 'Chờ rà soát'}
                    </span>
                  ) : (
                    <span className="badge-ok text-[11px]">
                      <CheckCircle2 size={12} /> Sẵn sàng gắn đợt
                    </span>
                  )}

                  {riskCount > 0 && (
                    <span className="badge-danger text-[11px]">
                      <AlertTriangle size={12} /> {riskCount} rủi ro
                    </span>
                  )}
                </div>

                {miss.length > 0 && (
                  <p className="text-[11px] leading-relaxed text-[#8A5A00]">
                    Chưa rõ: {miss.join(', ')}.
                  </p>
                )}
              </div>

              {q.user_notes && (
                <p className="line-clamp-2 rounded-[10px] border border-[#E7EEF9] bg-[#F8FAFE] px-3 py-2 text-xs text-[#475569]">
                  <span className="font-semibold text-[#0B1321]">Ghi chú:</span> {q.user_notes}
                </p>
              )}
            </div>

            {/* Footer Controls */}
            <div className="mt-4 space-y-2.5 border-t border-[#E7EEF9] pt-3.5">
              <div className="flex items-center gap-2">
                <select
                  className="input min-w-0 flex-1 text-xs"
                  defaultValue=""
                  aria-label={`Gắn báo giá ${q.supplier_name} vào đợt nhập`}
                  onChange={(e) => e.target.value && onAssign(q.id, e.target.value)}
                >
                  <option value="">Gắn vào đợt nhập...</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-ghost shrink-0 whitespace-nowrap px-3 text-xs"
                  onClick={() => onReview(q)}
                >
                  <PencilLine size={14} /> Rà soát
                </button>
              </div>

              {onDelete && (
                <div className="flex justify-end">
                  {confirmDeleteId === q.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDelete(q);
                        }}
                        className="rounded-lg bg-[#A4202E] px-2.5 py-1 text-xs font-bold text-white hover:opacity-90"
                      >
                        Xác nhận xóa
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg px-2 py-1 text-xs font-semibold text-[#475569] hover:bg-[#F5F8FE]"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(q.id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#64748B] transition-colors hover:bg-[#FDECEE] hover:text-[#A4202E]"
                    >
                      <Trash2 size={12} /> Xóa
                    </button>
                  )}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
