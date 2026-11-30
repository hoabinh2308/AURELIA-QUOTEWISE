'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatVND } from '@/lib/economics-engine';
import { parseSpreadsheetBytes } from '@/lib/imports/spreadsheet-reader';
import {
  mapRowsToBulkQuoteDrafts,
  mapRowsToSalesSettlementDrafts,
  type BulkQuoteDraft,
  type BulkSettlementDraft,
} from '@/lib/imports/bulk-import-mapper';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';

export default function BulkSpreadsheetImportModal({
  mode,
  batchId,
  defaultCurrency = 'VND',
  existingOrderRefs = [],
  onImported,
}: {
  mode: 'bulk_quotes' | 'sales_settlements';
  batchId: string | null;
  defaultCurrency?: string;
  existingOrderRefs?: string[];
  onImported: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [quoteDrafts, setQuoteDrafts] = useState<BulkQuoteDraft[]>([]);
  const [settlementDrafts, setSettlementDrafts] = useState<BulkSettlementDraft[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    setWarnings([]);
    setQuoteDrafts([]);
    setSettlementDrafts([]);
    setFileName(file.name);

    try {
      const ab = await file.arrayBuffer();
      const parsed = await parseSpreadsheetBytes({
        bytes: new Uint8Array(ab),
        fileName: file.name,
      });

      if (parsed.rows.length === 0) {
        setErr('Tệp không có dòng dữ liệu nào sau dòng tiêu đề.');
        return;
      }

      if (mode === 'bulk_quotes') {
        const mapped = mapRowsToBulkQuoteDrafts({
          rows: parsed.rows,
          batchId,
          defaultCurrency,
        });
        setQuoteDrafts(mapped.validDrafts);
        setWarnings(
          mapped.skippedRows.map((r) => `Dòng ${r.rowIndex}: ${r.reason}`)
        );
      } else {
        if (!batchId) {
          setErr('Thiếu mã đợt nhập để gắn dữ liệu quyết toán.');
          return;
        }
        const mapped = mapRowsToSalesSettlementDrafts({
          rows: parsed.rows,
          batchId,
          existingOrderRefs,
          defaultSourceRef: `Nhập tệp ${file.name}`,
        });
        setSettlementDrafts(mapped.validDrafts);
        const w: string[] = [];
        if (mapped.skippedDuplicates.length > 0) {
          w.push(`Bỏ qua ${mapped.skippedDuplicates.length} mã đơn bị trùng.`);
        }
        for (const inv of mapped.skippedInvalid) {
          w.push(`Dòng ${inv.rowIndex}: ${inv.reason}`);
        }
        setWarnings(w);
      }
    } catch (error) {
      setErr(
        error instanceof Error
          ? error.message
          : 'Không đọc được tệp Excel/CSV. Hãy kiểm tra lại định dạng (.xlsx, .csv).'
      );
    }
  }

  async function handleConfirmImport() {
    setErr(null);
    setImporting(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setImporting(false);
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    if (mode === 'bulk_quotes') {
      if (quoteDrafts.length === 0) {
        setImporting(false);
        return;
      }
      const payload = quoteDrafts.map((d) => ({
        user_id: user.id,
        batch_id: d.batch_id,
        supplier_name: d.supplier_name,
        quoted_item_name: d.quoted_item_name,
        quoted_unit: d.quoted_unit,
        currency: d.currency,
        unit_price: d.unit_price,
        moq: d.moq,
        shipping_fee: d.shipping_fee,
        vat_percent: d.vat_percent,
        deposit_percent: d.deposit_percent,
        user_notes: d.user_notes,
        source_type: 'manual' as const,
        pii_masked_before_ai: true,
        is_reviewed_by_user: false,
      }));
      const { error } = await runWithRetry(() =>
        supabase.from('supplier_quotes').insert(payload)
      );
      setImporting(false);
      if (error) {
        setErr(formatDbError(error));
        return;
      }
    } else {
      if (settlementDrafts.length === 0) {
        setImporting(false);
        return;
      }
      const payload = settlementDrafts.map((d) => ({
        user_id: user.id,
        batch_id: d.batch_id,
        order_ref: d.order_ref,
        platform_name: d.platform_name,
        sold_qty: d.sold_qty,
        customer_paid_amount: d.customer_paid_amount,
        platform_subsidy_amount: d.platform_subsidy_amount,
        settlement_amount: d.settlement_amount,
        commission_setting_percent: d.commission_setting_percent,
        commission_displayed_percent: d.commission_displayed_percent,
        commission_actual_amount: d.commission_actual_amount,
        ads_cost_amount: d.ads_cost_amount,
        external_ads_cost_amount: d.external_ads_cost_amount,
        refund_amount: d.refund_amount,
        packaging_cost_amount: d.packaging_cost_amount,
        other_selling_cost_amount: d.other_selling_cost_amount,
        settlement_status: d.settlement_status,
        settled_at: d.settlement_status === 'settled' ? new Date().toISOString() : null,
        source_ref: d.source_ref,
      }));
      const { error } = await runWithRetry(() =>
        supabase.from('sales_settlements').insert(payload)
      );
      setImporting(false);
      if (error) {
        setErr(formatDbError(error));
        return;
      }
    }

    setOpen(false);
    setQuoteDrafts([]);
    setSettlementDrafts([]);
    setFileName(null);
    onImported();
  }

  const totalPrepared =
    mode === 'bulk_quotes' ? quoteDrafts.length : settlementDrafts.length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-ghost px-3 py-1.5 text-xs text-[#0B47CF]"
      >
        <FileSpreadsheet size={14} />{' '}
        {mode === 'bulk_quotes'
          ? 'Nhập Excel / CSV nhiều mã'
          : 'Nhập file quyết toán (.xlsx / .csv)'}
      </button>

      {mounted &&
        open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0B1321]/50 p-4"
          >
            <div className="card max-h-[88vh] w-full max-w-3xl space-y-4 overflow-y-auto bg-white p-5 sm:p-6 text-xs">
              <div className="flex items-start justify-between gap-3 border-b border-[#DCE6F5] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#0B1321]">
                    {mode === 'bulk_quotes'
                      ? 'Nhập hàng loạt báo giá nhiều mã từ Excel / CSV'
                      : 'Nhập file sao kê quyết toán (.xlsx / .csv)'}
                  </h3>
                  <p className="mt-1 text-[11px] text-[#475569]">
                    Đọc trực tiếp trên trình duyệt, tự che SĐT, email, số tài khoản và để trống ô
                    thiếu số liệu trước khi bạn xác nhận lưu.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Đóng"
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1.5 text-[#475569] hover:bg-[#F5F8FE]"
                >
                  <X size={16} />
                </button>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-[#DCE6F5] bg-[#F8FAFF] p-5 text-center hover:border-[#0B47CF]">
                <Upload size={20} className="text-[#0B47CF]" />
                <span className="font-semibold text-[#0F172A]">
                  {fileName ? `Đã chọn: ${fileName}` : 'Chọn tệp .xlsx hoặc .csv để xem trước'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.csv,.tsv"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>

              {err && (
                <div className="flex items-start gap-2 rounded-[12px] border border-[#F5C2C7] bg-[#FDECEE] p-3 font-semibold text-[#A4202E]">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <span>{err}</span>
                </div>
              )}

              {warnings.length > 0 && (
                <div className="rounded-[12px] border border-[#F5A623]/40 bg-[#FFF4DB] p-3 text-[#8A5A00]">
                  {warnings.map((w, i) => (
                    <div key={i}>{w}</div>
                  ))}
                </div>
              )}

              {mode === 'bulk_quotes' && quoteDrafts.length > 0 && (
                <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-[12px] border border-[#DCE6F5] p-3">
                  {quoteDrafts.map((d) => (
                    <div key={d.rowIndex} className="flex flex-wrap justify-between gap-2 border-b border-[#F1F5F9] pb-1.5">
                      <span>
                        <strong>Dòng {d.rowIndex}:</strong> {d.supplier_name} ·{' '}
                        {d.quoted_item_name ?? 'Chưa rõ tên hàng'}
                      </span>
                      <span className="font-mono font-bold text-[#0B47CF]">
                        {d.unit_price !== null ? `${d.unit_price.toLocaleString('vi-VN')} ${d.currency}` : 'Thiếu đơn giá'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {mode === 'sales_settlements' && settlementDrafts.length > 0 && (
                <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-[12px] border border-[#DCE6F5] p-3">
                  {settlementDrafts.map((d) => (
                    <div key={d.rowIndex} className="flex flex-wrap justify-between gap-2 border-b border-[#F1F5F9] pb-1.5">
                      <span>
                        <strong>{d.order_ref}</strong> · Khách trả:{' '}
                        {d.customer_paid_amount !== null ? formatVND(d.customer_paid_amount) : 'Trống'}
                      </span>
                      <span className="font-semibold text-[#15803D]">
                        {d.settlement_amount !== null
                          ? `Quyết toán: ${formatVND(d.settlement_amount)}`
                          : 'Chờ quyết toán'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-[#DCE6F5] pt-3">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="btn-ghost px-4 py-2 text-xs"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={importing || totalPrepared === 0}
                  onClick={handleConfirmImport}
                  className="btn-primary px-4 py-2 text-xs disabled:opacity-45"
                >
                  <CheckCircle2 size={14} />{' '}
                  {importing ? 'Đang ghi...' : `Xác nhận nhập ${totalPrepared} dòng`}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
