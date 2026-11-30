'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  GitCompare,
  History,
  Lock,
  PlusCircle,
} from 'lucide-react';
import { formatVND } from '@/lib/economics-engine';
import { getFrozenPlanPanelVisibility } from '@/lib/batch-event-visibility';
import type { PlanVersionFieldDiff } from '@/lib/plan-versions';
import type { PlanVersion } from '@/types/database';

const DEPOSIT_BASE_LABELS: Record<string, string> = {
  goods_only: 'Tính trên tiền hàng',
  total_order: 'Tính trên tổng đơn',
  unconfirmed: 'Chưa rõ cơ sở cọc',
};

const PRICE_BASIS_LABELS: Record<string, string> = {
  ex_factory: 'Tại xưởng (EXW)',
  foreign_warehouse: 'Kho gom nước ngoài',
  delivered_shop: 'Giao về kho shop',
  unknown: 'Chưa rõ điểm nhận giá',
};

function formatVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return 'Chưa có';
  if (typeof val === 'number') return val.toLocaleString('vi-VN');
  return String(val);
}

export default function FrozenPlanVersionsPanel({
  versions,
  activeVersion,
  liveQuoteModifiedSinceFreeze,
  diffsFromPrevious,
  previousVersionNumber,
  creating,
  onSelectVersion,
  onCreateNewVersion,
}: {
  versions: PlanVersion[];
  activeVersion: PlanVersion | null;
  liveQuoteModifiedSinceFreeze: boolean;
  diffsFromPrevious: PlanVersionFieldDiff[];
  previousVersionNumber: number | null;
  creating: boolean;
  onSelectVersion: (id: string) => void;
  onCreateNewVersion: () => void;
}) {
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  if (!activeVersion) return null;

  const visibility = getFrozenPlanPanelVisibility({
    versionsCount: versions.length,
    liveQuoteModifiedSinceFreeze,
    previousVersionNumber,
  });

  const showDetails = !visibility.showCompactOnly || detailsExpanded;
  const snapQuote = activeVersion.snapshot_quote as Record<string, unknown>;
  const snapEval = activeVersion.snapshot_evaluation as Record<string, unknown>;
  const snapAssumptions = activeVersion.snapshot_assumptions as Record<string, unknown>;

  return (
    <section
      className={`card border-[#15803D]/35 bg-[#F4FBF6] ${
        showDetails ? 'space-y-4 p-5 sm:p-6' : 'px-4 py-3 sm:px-5'
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          showDetails ? 'border-b border-[#BCE3C8] pb-3' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <Lock size={16} className="shrink-0 text-[#15803D]" />
          <h2 className="text-sm font-bold text-[#0B1321] sm:text-base">
            Bản chốt đã lưu (v{activeVersion.version_number})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visibility.showVersionSwitcher && (
            <div className="flex items-center gap-1 rounded-xl bg-white p-1 text-xs">
              <History size={13} className="ml-1 text-[#475569]" />
              {versions.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onSelectVersion(v.id)}
                  className={`rounded-lg px-2.5 py-1 font-bold transition-colors ${
                    v.id === activeVersion.id
                      ? 'bg-[#0B47CF] text-white'
                      : 'text-[#475569] hover:bg-[#ECF3FE]'
                  }`}
                >
                  v{v.version_number}
                </button>
              ))}
            </div>
          )}

          {visibility.showCreateNewVersionButton && (
            <button
              type="button"
              disabled={creating}
              onClick={onCreateNewVersion}
              className="btn-ghost min-h-[34px] bg-white px-3 py-1.5 text-xs text-[#0B47CF]"
            >
              <PlusCircle size={14} />{' '}
              {creating
                ? 'Đang tạo...'
                : `Tạo phiên bản chốt mới (v${activeVersion.version_number + 1})`}
            </button>
          )}

          {visibility.showCompactOnly && (
            <button
              type="button"
              onClick={() => setDetailsExpanded((v) => !v)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#166534] hover:bg-white/80"
            >
              <span>{detailsExpanded ? 'Thu gọn' : 'Xem chi tiết'}</span>
              {detailsExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
        </div>
      </div>

      {liveQuoteModifiedSinceFreeze && (
        <div className="flex items-start gap-2 rounded-[12px] border border-[#B45309]/35 bg-[#FFF7ED] px-3.5 py-2.5 text-xs font-semibold text-[#9A3412]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>
            Lưu ý: báo giá gốc đã thay đổi sau khi chốt v{versions[0]?.version_number}. Bản bên dưới vẫn giữ nguyên lúc chốt. Bấm “Tạo phiên bản chốt mới” nếu muốn lưu và so sánh v{activeVersion.version_number + 1}.
          </span>
        </div>
      )}

      {showDetails && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1.5 rounded-[12px] border border-[#DCE6F5] bg-white p-3.5 text-xs">
            <div className="font-bold uppercase tracking-wide text-[#475569]">
              Điều khoản báo giá lúc chốt
            </div>
            <div>
              Nhà cung cấp: <b>{formatVal(snapQuote.supplier_name)}</b>
            </div>
            <div>
              Đơn giá: <b className="num">{formatVal(snapQuote.unit_price)}</b>{' '}
              {formatVal(snapQuote.currency)}
            </div>
            <div>
              MOQ: <b className="num">{formatVal(snapQuote.moq)}</b>
            </div>
            <div>
              Phí vận chuyển: <b className="num">{formatVal(snapQuote.shipping_fee)}</b>
            </div>
            <div>
              Cọc: <b className="num">{formatVal(snapQuote.deposit_percent)}%</b> (
              {typeof snapQuote.deposit_base === 'string'
                ? DEPOSIT_BASE_LABELS[snapQuote.deposit_base] ?? snapQuote.deposit_base
                : 'Chưa rõ'}
              )
            </div>
            <div>
              Điều kiện giá:{' '}
              <b>
                {typeof snapQuote.price_basis === 'string'
                  ? PRICE_BASIS_LABELS[snapQuote.price_basis] ?? snapQuote.price_basis
                  : 'Chưa có'}
              </b>
            </div>
          </div>

          <div className="space-y-1.5 rounded-[12px] border border-[#DCE6F5] bg-white p-3.5 text-xs">
            <div className="font-bold uppercase tracking-wide text-[#475569]">
              Kết quả tính &amp; giả định đợt lúc chốt
            </div>
            <div>
              Phải chuyển hôm nay:{' '}
              <b className="num text-[#0B47CF]">
                {typeof snapEval.cashRequiredToday === 'number'
                  ? formatVND(snapEval.cashRequiredToday)
                  : 'Chưa đủ số liệu'}
              </b>
            </div>
            <div>
              Tổng chi phí đã biết:{' '}
              <b className="num text-[#0B1321]">
                {typeof snapEval.totalKnownCost === 'number'
                  ? formatVND(snapEval.totalKnownCost)
                  : 'Chưa đủ số liệu'}
              </b>
            </div>
            <div>
              Giá vốn / đơn vị:{' '}
              <b className="num text-[#0B1321]">
                {typeof snapEval.landedCostPerUnit === 'number'
                  ? formatVND(snapEval.landedCostPerUnit)
                  : 'Chưa đủ số liệu'}
              </b>
            </div>
            <div>
              Số lượng mục tiêu:{' '}
              <b className="num">{formatVal(snapAssumptions.target_quantity)}</b>{' '}
              {formatVal(snapAssumptions.unit_label)}
            </div>
            <div>
              Ghi chú chốt: <b>{activeVersion.selection_note ?? 'Không có'}</b>
            </div>
          </div>

          <div className="space-y-1.5 rounded-[12px] border border-[#DCE6F5] bg-white p-3.5 text-xs">
            <div className="font-bold uppercase tracking-wide text-[#475569]">
              Tin nhắn gốc (đã che PII)
            </div>
            <p className="max-h-32 overflow-y-auto whitespace-pre-wrap leading-relaxed text-[#475569]">
              {activeVersion.snapshot_raw_message || 'Không có nội dung tin nhắn đính kèm.'}
            </p>
            <div className="pt-1 text-[11px] text-[#64748B]">
              Thời điểm đóng băng: {activeVersion.created_at.slice(0, 19).replace('T', ' ')}
            </div>
          </div>
        </div>
      )}

      {visibility.showVersionDiffTable && previousVersionNumber !== null && (
        <div className="space-y-2 rounded-[12px] border border-[#DCE6F5] bg-white p-3.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-[#0B47CF]">
            <GitCompare size={14} />
            <span>
              So sánh v{previousVersionNumber} → v{activeVersion.version_number}
            </span>
          </div>
          {diffsFromPrevious.length === 0 ? (
            <p className="text-[#475569]">
              Không có thay đổi về giá, điều khoản hay giả định so với v{previousVersionNumber}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[#DCE6F5] text-[11px] text-[#475569]">
                    <th className="py-1.5 pr-3">Trường</th>
                    <th className="py-1.5 pr-3">Phiên bản v{previousVersionNumber}</th>
                    <th className="py-1.5">Phiên bản v{activeVersion.version_number}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {diffsFromPrevious.map((d) => (
                    <tr key={d.field}>
                      <td className="py-1.5 pr-3 font-semibold text-[#0B1321]">{d.label}</td>
                      <td className="num py-1.5 pr-3 text-[#475569]">{formatVal(d.oldValue)}</td>
                      <td className="num py-1.5 font-bold text-[#0B47CF]">{formatVal(d.newValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
