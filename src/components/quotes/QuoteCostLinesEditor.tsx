'use client';

import { Plus, Trash2 } from 'lucide-react';
import type { CostLineCalcMethod, CostLineStatus, CostLineType } from '@/lib/economics-engine';
import MoneyInput from '@/components/ui/MoneyInput';

export interface DraftCostLine {
  id: string;
  cost_type: CostLineType;
  label: string;
  calc_method: CostLineCalcMethod;
  amount: string;
  rate_percent: string;
  currency: string;
  fx_rate: string;
  status: CostLineStatus;
  collect_timing: 'upfront' | 'on_shipment' | 'post_delivery' | 'unknown';
  is_from_price: boolean;
}

const COST_TYPE_OPTIONS: { value: CostLineType; label: string }[] = [
  { value: 'domestic_shipping', label: 'Ship nội địa (xưởng → kho gom)' },
  { value: 'international_freight', label: 'Cước vận chuyển quốc tế' },
  { value: 'buying_agent_fee', label: 'Phí mua hộ / trung gian' },
  { value: 'inspection', label: 'Phí kiểm đếm' },
  { value: 'packaging', label: 'Đóng gói / đóng gỗ' },
  { value: 'tax', label: 'Thuế / lệ phí' },
  { value: 'certification', label: 'Hợp quy / kiểm định' },
  { value: 'other', label: 'Chi phí khác' },
];

export default function QuoteCostLinesEditor({
  lines,
  defaultCurrency = 'VND',
  onChange,
}: {
  lines: DraftCostLine[];
  defaultCurrency?: string;
  onChange: (next: DraftCostLine[]) => void;
}) {
  function addLine() {
    onChange([
      ...lines,
      {
        id: `cl-${Date.now()}-${lines.length}`,
        cost_type: 'other',
        label: '',
        calc_method: 'fixed_total',
        amount: '',
        rate_percent: '',
        currency: defaultCurrency,
        fx_rate: '',
        status: 'confirmed',
        collect_timing: 'post_delivery',
        is_from_price: false,
      },
    ]);
  }

  function patch(idx: number, update: Partial<DraftCostLine>) {
    onChange(lines.map((item, i) => (i === idx ? { ...item, ...update } : item)));
  }

  return (
    <div className="rounded-[12px] bg-[#F5F8FE] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#0B1321]">
          Danh sách dòng chi phí bổ sung ({lines.length})
        </span>
        <button
          type="button"
          onClick={addLine}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B47CF] hover:text-[#2A68DE]"
        >
          <Plus size={14} /> Thêm khoản phí
        </button>
      </div>

      {lines.length === 0 ? (
        <p className="text-xs text-[#64748B]">
          Thêm phí kiểm đếm, đóng gói, ship nội địa để tính đủ chi phí.
        </p>
      ) : (
        <div className="space-y-2.5">
          {lines.map((cl, idx) => (
            <div key={cl.id} className="space-y-2 rounded-lg border border-[#DCE6F5] bg-white p-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <select
                  className="input text-xs sm:col-span-4"
                  value={cl.cost_type}
                  onChange={(e) => patch(idx, { cost_type: e.target.value as CostLineType })}
                >
                  {COST_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  className="input text-xs sm:col-span-4"
                  placeholder="Tên khoản phí"
                  value={cl.label}
                  onChange={(e) => patch(idx, { label: e.target.value })}
                />
                <select
                  className="input text-xs sm:col-span-3"
                  value={cl.calc_method}
                  onChange={(e) => patch(idx, { calc_method: e.target.value as CostLineCalcMethod })}
                >
                  <option value="fixed_total">Trọn gói cả đơn</option>
                  <option value="per_unit">Theo từng sản phẩm</option>
                  <option value="percent_of_goods">% trên tiền hàng</option>
                  <option value="per_kg">Theo kg</option>
                </select>
                <button
                  type="button"
                  aria-label="Xóa dòng chi phí"
                  onClick={() => onChange(lines.filter((_, i) => i !== idx))}
                  className="inline-flex items-center justify-center rounded-lg p-2 text-[#475569] hover:bg-[#FDECEE] hover:text-[#A4202E] sm:col-span-1"
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                {cl.calc_method === 'percent_of_goods' ? (
                  <input
                    className="input num text-xs sm:col-span-4"
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    placeholder="Tỷ lệ (%)"
                    value={cl.rate_percent}
                    onChange={(e) => patch(idx, { rate_percent: e.target.value })}
                  />
                ) : (
                  <MoneyInput
                    className="input num text-xs sm:col-span-4"
                    placeholder="Số tiền"
                    value={cl.amount}
                    onValueChange={(val) => patch(idx, { amount: val })}
                  />
                )}
                <select
                  className="input text-xs sm:col-span-4"
                  value={cl.status}
                  onChange={(e) => patch(idx, { status: e.target.value as CostLineStatus })}
                >
                  <option value="confirmed">Đã xác nhận</option>
                  <option value="estimated">Ước tính</option>
                  <option value="unconfirmed">Chưa xác nhận</option>
                  <option value="included_in_total">Đã nằm trong tổng (không cộng lại)</option>
                </select>
                <select
                  className="input text-xs sm:col-span-4"
                  value={cl.collect_timing}
                  onChange={(e) =>
                    patch(idx, {
                      collect_timing: e.target.value as DraftCostLine['collect_timing'],
                    })
                  }
                >
                  <option value="post_delivery">Trả sau / khi nhận</option>
                  <option value="upfront">Thu ngay hôm nay (cùng cọc)</option>
                  <option value="on_shipment">Thu khi gửi hàng</option>
                </select>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#475569]">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-[#0B47CF]"
                  checked={cl.is_from_price}
                  onChange={(e) => patch(idx, { is_from_price: e.target.checked })}
                />
                <span>Giá chào &quot;từ...&quot; (chưa chốt mức cố định, không cộng vào tổng)</span>
              </label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
