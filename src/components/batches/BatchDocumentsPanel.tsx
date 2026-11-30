'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import { evaluateFinalizeReadiness } from '@/lib/economics-engine';
import type { BatchDocument, DocType, DocumentStatus, Quote } from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import TermHelpTip from '@/components/ui/TermHelpTip';

const STATUS_LABELS: Record<DocumentStatus, { label: string; cls: string }> = {
  not_received: { label: 'Chưa nhận', cls: 'bg-[#FDECEE] text-[#A4202E]' },
  received_pending_reconcile: {
    label: 'Đã nhận chờ đối chiếu',
    cls: 'bg-[#FEF3C7] text-[#9A3412]',
  },
  reconciled: { label: 'Đã đối chiếu', cls: 'bg-[#E6F6EC] text-[#15803D]' },
  needs_more: { label: 'Cần bổ sung', cls: 'bg-[#FFF7ED] text-[#C2410C]' },
};

const DOC_TYPE_LABELS: Array<{ value: DocType; label: string }> = [
  { value: 'contract', label: 'Hợp đồng / phụ lục' },
  { value: 'invoice', label: 'Hóa đơn GTGT / chứng từ thu' },
  { value: 'supplier_quote', label: 'Báo giá chính thức có dấu' },
  { value: 'freight_rate', label: 'Biểu cước vận chuyển' },
  { value: 'order_screenshot', label: 'Ảnh đơn hàng' },
  { value: 'other', label: 'Chứng từ khác' },
];

export default function BatchDocumentsPanel({
  batchId,
  quotes,
  documents,
  onChanged,
}: {
  batchId: string;
  quotes: Quote[];
  documents: BatchDocument[];
  onChanged: () => void;
}) {
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<DocType>('contract');
  const [quoteId, setQuoteId] = useState('');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [itemOrParcelCode, setItemOrParcelCode] = useState('');
  const [docDate, setDocDate] = useState('');
  const [provenClause, setProvenClause] = useState('');
  const [status, setStatus] = useState<DocumentStatus>('not_received');
  const [requiredBeforeDeposit, setRequiredBeforeDeposit] = useState(true);
  const [reviewedBy, setReviewedBy] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showExtraDocFields, setShowExtraDocFields] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const readiness = evaluateFinalizeReadiness({
    documents: documents.map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      requiredBeforeDeposit: d.required_before_deposit,
      quoteId: d.quote_id,
    })),
  });

  async function addDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setErr('Nhập tên chứng từ trước khi lưu.');
      return;
    }

    setSaving(true);
    setErr(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    const nowIso = new Date().toISOString();
    const { error } = await runWithRetry(() =>
      supabase.from('documents').insert({
        user_id: user.id,
        batch_id: batchId,
        quote_id: quoteId || null,
        doc_type: docType,
        title: title.trim(),
        counterparty_name: counterpartyName.trim()
          ? sanitizeTextForStorage(counterpartyName.trim())
          : null,
        item_or_parcel_code: itemOrParcelCode.trim() || null,
        doc_date: docDate || null,
        proven_clause: provenClause.trim() ? sanitizeTextForStorage(provenClause.trim()) : null,
        status,
        required_before_deposit: requiredBeforeDeposit,
        reviewed_by: reviewedBy.trim() || null,
        reviewed_at: status === 'reconciled' ? nowIso : null,
        source_ref: sourceRef.trim() ? sanitizeTextForStorage(sourceRef.trim()) : null,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setTitle('');
    setCounterpartyName('');
    setItemOrParcelCode('');
    setDocDate('');
    setProvenClause('');
    setSourceRef('');
    setStatus('not_received');
    setShowAddForm(false);
    setShowExtraDocFields(false);
    onChanged();
  }

  async function updateDocumentStatus(doc: BatchDocument, nextStatus: DocumentStatus) {
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient()
        .from('documents')
        .update({
          status: nextStatus,
          reviewed_at: nextStatus === 'reconciled' ? new Date().toISOString() : doc.reviewed_at,
        })
        .eq('id', doc.id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function toggleRequiredBeforeDeposit(doc: BatchDocument) {
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient()
        .from('documents')
        .update({ required_before_deposit: !doc.required_before_deposit })
        .eq('id', doc.id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function removeDocument(id: string) {
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient().from('documents').delete().eq('id', id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
        <div className="flex items-center gap-2">
          <FileCheck2 size={18} className="text-[#0B47CF]" />
          <h2 className="flex items-center text-base font-bold text-[#0B1321]">
            <span>Chứng từ trước khi cọc ({documents.length})</span>
            <TermHelpTip
              term="Chứng từ trước khi cọc"
              meaning="Lưu hóa đơn, hợp đồng và theo dõi trạng thái đối chiếu. Chứng từ đánh dấu bắt buộc nhưng chưa đối chiếu sẽ tự khóa nút Chốt xưởng."
            />
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!readiness.canFinalize && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FDECEE] px-3 py-1 text-xs font-bold text-[#A4202E]">
              <Lock size={13} /> Chưa xong {readiness.blockingDocuments.length} mục bắt buộc
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className={showAddForm ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
          >
            {showAddForm ? 'Đóng biểu mẫu' : (<><Plus size={14} /> Thêm chứng từ</>)}
          </button>
        </div>
      </div>

      {!readiness.canFinalize && readiness.blockReason && (
        <div className="flex items-start gap-2 rounded-[12px] border border-[#A4202E]/30 bg-[#FDECEE] px-3.5 py-2.5 text-xs font-semibold text-[#A4202E]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>{readiness.blockReason}</span>
        </div>
      )}

      {documents.length > 0 && (
        <div className="space-y-2">
          {documents.map((d) => {
            const st = STATUS_LABELS[d.status];
            const linkedQuote = quotes.find((q) => q.id === d.quote_id);
            return (
              <div
                key={d.id}
                className="flex flex-col gap-2 rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-[#0B1321]">
                    <span>{d.title}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
                      {st.label}
                    </span>
                    {d.required_before_deposit && (
                      <span className="rounded-full bg-[#0B47CF]/10 px-2 py-0.5 text-[10px] font-bold text-[#0B47CF]">
                        Bắt buộc trước khi cọc
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[#475569]">
                    {linkedQuote && <span>Xưởng: <b>{linkedQuote.supplier_name}</b></span>}
                    {d.counterparty_name && <span>Bên liên quan: <b>{d.counterparty_name}</b></span>}
                    {d.item_or_parcel_code && <span>Mã hàng/kiện: <b>{d.item_or_parcel_code}</b></span>}
                    {d.doc_date && <span>Ngày: {d.doc_date}</span>}
                    {d.proven_clause && <span>Điều khoản chứng minh: <b>{d.proven_clause}</b></span>}
                    {d.reviewed_by && <span>Người rà: {d.reviewed_by}</span>}
                    {d.source_ref && <span>Nguồn: {d.source_ref}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Trạng thái chứng từ ${d.title}`}
                    className="input min-h-[34px] py-1 text-xs"
                    value={d.status}
                    onChange={(e) => updateDocumentStatus(d, e.target.value as DocumentStatus)}
                  >
                    <option value="not_received">Chưa nhận</option>
                    <option value="received_pending_reconcile">Đã nhận chờ đối chiếu</option>
                    <option value="reconciled">Đã đối chiếu</option>
                    <option value="needs_more">Cần bổ sung</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => toggleRequiredBeforeDeposit(d)}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                      d.required_before_deposit
                        ? 'bg-[#ECF3FE] text-[#0B47CF]'
                        : 'bg-white text-[#475569]'
                    }`}
                  >
                    {d.required_before_deposit ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 size={12} /> Bắt buộc trước cọc
                      </span>
                    ) : (
                      'Không bắt buộc'
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Xóa chứng từ"
                    onClick={() => removeDocument(d.id)}
                    className="rounded-lg p-1.5 text-[#A4202E] hover:bg-[#FDECEE]"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {documents.length === 0 && !showAddForm && (
        <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
          Chưa có chứng từ nào
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={addDocument}
          className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Tên chứng từ *</label>
              <input
                className="input bg-white text-xs sm:text-sm"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Loại chứng từ</label>
              <select
                className="input bg-white text-xs sm:text-sm"
                value={docType}
                onChange={(e) => setDocType(e.target.value as DocType)}
              >
                {DOC_TYPE_LABELS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Áp dụng cho</label>
              <select
                className="input bg-white text-xs sm:text-sm"
                value={quoteId}
                onChange={(e) => setQuoteId(e.target.value)}
              >
                <option value="">Áp dụng chung toàn đợt</option>
                {quotes.map((q) => (
                  <option key={q.id} value={q.id}>
                    Chỉ riêng: {q.supplier_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Trạng thái</label>
              <select
                className="input bg-white text-xs sm:text-sm"
                value={status}
                onChange={(e) => setStatus(e.target.value as DocumentStatus)}
              >
                <option value="not_received">Chưa nhận</option>
                <option value="received_pending_reconcile">Đã nhận chờ đối chiếu</option>
                <option value="reconciled">Đã đối chiếu</option>
                <option value="needs_more">Cần bổ sung</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowExtraDocFields((v) => !v)}
            className="text-xs font-semibold text-[#0B47CF] hover:underline"
          >
            {showExtraDocFields ? 'Ẩn thông tin bổ sung' : '+ Thêm thông tin chi tiết (mã kiện, ngày, điều khoản...)'}
          </button>

          {showExtraDocFields && (
            <div className="grid grid-cols-1 gap-4 border-t border-[#E7EEF9] pt-3 sm:grid-cols-2">
              <div>
                <label className="label">Bên phát hành</label>
                <input
                  className="input bg-white text-xs"
                  value={counterpartyName}
                  onChange={(e) => setCounterpartyName(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Mã hàng / mã kiện</label>
                <input
                  className="input bg-white text-xs"
                  value={itemOrParcelCode}
                  onChange={(e) => setItemOrParcelCode(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Ngày chứng từ</label>
                <input
                  className="input bg-white text-xs"
                  type="date"
                  value={docDate}
                  onChange={(e) => setDocDate(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Người đối chiếu</label>
                <input
                  className="input bg-white text-xs"
                  value={reviewedBy}
                  onChange={(e) => setReviewedBy(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Điều khoản chứng minh</label>
                <input
                  className="input bg-white text-xs"
                  value={provenClause}
                  onChange={(e) => setProvenClause(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Nguồn dẫn / tên tệp</label>
                <input
                  className="input bg-white text-xs"
                  value={sourceRef}
                  onChange={(e) => setSourceRef(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E7EEF9] pt-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#475569]">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#0B47CF]"
                checked={requiredBeforeDeposit}
                onChange={(e) => setRequiredBeforeDeposit(e.target.checked)}
              />
              <span>Bắt buộc đối chiếu trước khi cọc</span>
            </label>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary min-h-[36px] px-4 py-1.5 text-xs"
            >
              <Plus size={14} /> Lưu chứng từ
            </button>
          </div>
        </form>
      )}

      {err && (
        <div className="flex items-start gap-2 rounded-[12px] bg-[#FDECEE] px-3 py-2 text-xs font-semibold text-[#A4202E]">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
    </section>
  );
}
