'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  FileWarning,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Video,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import type { SafeIncidentClaimDraft } from '@/lib/ai/post-finalize-guards';
import {
  buildIncidentCommittedTermsSnapshot,
  evaluateIncidentsSummary,
  formatVND,
} from '@/lib/economics-engine';
import { sanitizePayeeNameWithoutBankAccount } from '@/lib/privacy-sanitizer';
import { deleteOwnedStorageFile, sanitizeTextForStorage } from '@/lib/procurement-actions';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import type { PreparedAttachment } from '@/lib/browser-redactor';
import type {
  BatchCommitment,
  IncidentRecord,
  PlanVersion,
  ShipmentRecord,
  WarehouseReceiptRecord,
} from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import TermHelpTip from '@/components/ui/TermHelpTip';
import DocumentRedactor, { type RedactorPageInput } from '@/components/redaction/DocumentRedactor';

const SOURCE_KIND_LABELS: Record<IncidentRecord['source_kind'], string> = {
  shipment: 'Sự cố vận đơn',
  return_order: 'Đơn hoàn sàn',
  warehouse_shortage: 'Kho nhận thiếu / lỗi',
};

const STATUS_LABELS: Record<IncidentRecord['status'], string> = {
  open: 'Mới mở',
  negotiating: 'Đang thương lượng',
  resolved: 'Đã thống nhất hướng xử lý',
  closed: 'Đã đóng hồ sơ',
};

function parseOptionalNonNegNumber(raw: string): number | null {
  const num = parseLocaleNumber(raw);
  return num !== null && num >= 0 ? num : null;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export default function BatchIncidentsPanel({
  batchId,
  incidents,
  shipments,
  receipts,
  planVersions,
  commitments,
  onChanged,
}: {
  batchId: string;
  incidents: IncidentRecord[];
  shipments: ShipmentRecord[];
  receipts: WarehouseReceiptRecord[];
  planVersions: PlanVersion[];
  commitments: BatchCommitment[];
  onChanged: () => void;
}) {
  // Mở hồ sơ mới (ô số để trống, không mặc định 0 giả)
  const [sourceKind, setSourceKind] = useState<IncidentRecord['source_kind']>('shipment');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [shipmentId, setShipmentId] = useState('');
  const [receiptId, setReceiptId] = useState('');
  const [title, setTitle] = useState('');
  const [missingQty, setMissingQty] = useState('');
  const [actualExtraCost, setActualExtraCost] = useState('');
  const [assigneeName, setAssigneeName] = useState('');
  const [evidenceVideoUrl, setEvidenceVideoUrl] = useState('');

  // Che ảnh mở kiện trên trình duyệt trước khi upload lên quote-sources
  const [redactorPages, setRedactorPages] = useState<RedactorPageInput[]>([]);
  const [redactedAttachment, setRedactedAttachment] = useState<PreparedAttachment | null>(null);

  // Sửa 3 lớp bồi thường tách riêng cho từng hồ sơ
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<IncidentRecord['status']>('negotiating');
  const [editCarrierOffered, setEditCarrierOffered] = useState('');
  const [editShopAccepted, setEditShopAccepted] = useState('');
  const [editReceivedAmount, setEditReceivedAmount] = useState('');
  const [editPayoutProofRef, setEditPayoutProofRef] = useState('');
  const [editAssignee, setEditAssignee] = useState('');

  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [claimDrafts, setClaimDrafts] = useState<Record<string, SafeIncidentClaimDraft>>({});
  const [draftLoadingId, setDraftLoadingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleDraftClaim(inc: IncidentRecord) {
    setErr(null);
    setDraftLoadingId(inc.id);
    const linkedShip = shipments.find((s) => s.id === inc.shipment_id);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'draft_incident_claim',
          targetCounterparty:
            inc.source_kind === 'shipment'
              ? 'carrier'
              : inc.source_kind === 'return_order'
                ? 'platform'
                : 'supplier',
          incidentTitle: inc.title,
          sourceKind: inc.source_kind,
          trackingCode: linkedShip?.tracking_code ?? null,
          missingOrDamagedQty: inc.missing_or_damaged_qty,
          actualExtraCost: inc.actual_extra_cost,
          carrierOfferedAmount: inc.carrier_offered_amount,
          shopAcceptedAmount: inc.shop_accepted_amount,
          committedTermsSnapshot: inc.committed_terms_snapshot,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error ?? 'AI chưa soạn được, bạn có thể tự viết.');
        return;
      }
      setClaimDrafts((prev) => ({
        ...prev,
        [inc.id]: json.draft as SafeIncidentClaimDraft,
      }));
    } catch {
      setErr('Mất kết nối AI. Bạn vẫn có thể xem điều khoản đã chốt để tự nhắn đối tác.');
    } finally {
      setDraftLoadingId(null);
    }
  }
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const summary = useMemo(
    () =>
      evaluateIncidentsSummary(
        incidents.map((inc) => ({
          id: inc.id,
          sourceKind: inc.source_kind,
          status: inc.status,
          missingOrDamagedQty: inc.missing_or_damaged_qty,
          actualExtraCost: inc.actual_extra_cost,
          carrierOfferedAmount: inc.carrier_offered_amount,
          shopAcceptedAmount: inc.shop_accepted_amount,
          receivedCompensationAmount: inc.received_compensation_amount,
          payoutProofRef: inc.payout_proof_ref,
        }))
      ),
    [incidents]
  );

  const latestPlanVersion = planVersions[0] ?? null;

  const frozenSnapshotPreview = useMemo(() => {
    const snapQuote = latestPlanVersion
      ? (latestPlanVersion.snapshot_quote as Record<string, unknown>)
      : null;
    const snapEval = latestPlanVersion
      ? (latestPlanVersion.snapshot_evaluation as Record<string, unknown>)
      : null;
    const numOrNull = (val: unknown): number | null =>
      typeof val === 'number' && Number.isFinite(val) ? val : null;

    return buildIncidentCommittedTermsSnapshot({
      planVersion: latestPlanVersion
        ? {
            id: latestPlanVersion.id,
            versionNumber: latestPlanVersion.version_number,
            selectedSupplierName:
              typeof snapQuote?.supplier_name === 'string' ? snapQuote.supplier_name : null,
            lockedTotalKnown: numOrNull(snapEval?.totalKnownCost),
            lockedDepositAmount: numOrNull(snapEval?.cashRequiredToday),
            lockedUnitCostMin:
              numOrNull(snapEval?.landedCostPerUnitMin) ?? numOrNull(snapEval?.landedCostPerUnit),
            lockedUnitCostMax:
              numOrNull(snapEval?.landedCostPerUnitMax) ?? numOrNull(snapEval?.landedCostPerUnit),
            committedAt: latestPlanVersion.created_at,
          }
        : null,
      commitments: commitments.map((c) => ({
        id: c.id,
        clauseText: c.commitment_text,
        counterpartyType: c.category,
        counterpartyName: c.counterparty_name,
        status: c.confirmed_by_user ? 'confirmed' : 'draft',
        confirmedByUser: c.confirmed_by_user,
        sourceRef: c.source_ref,
      })),
    });
  }, [latestPlanVersion, commitments]);

  function handleEvidenceFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    setRedactedAttachment(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRedactorPages([{ pageIndex: 0, dataUrl: reader.result }]);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateIncident(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setInfo(null);

    if (!title.trim()) {
      setErr('Hãy nhập mô tả sự cố.');
      return;
    }

    if (redactorPages.length > 0 && !redactedAttachment) {
      setErr('Bấm "Xác nhận ảnh đã che" trước khi lưu.');
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    let uploadedEvidencePath: string | null = null;
    if (redactedAttachment && redactedAttachment.redactedInBrowser) {
      const storagePath = `${user.id}/incidents/${batchId}-${Date.now()}.png`;
      const blob = base64ToBlob(redactedAttachment.base64, redactedAttachment.mimeType);
      const up = await supabase.storage
        .from('quote-sources')
        .upload(storagePath, blob, { contentType: redactedAttachment.mimeType, upsert: false });
      if (up.error) {
        setSaving(false);
        setErr(`Không thể tải ảnh đã che lên kho lưu trữ: ${up.error.message}`);
        return;
      }
      uploadedEvidencePath = storagePath;
    }

    const sanitizedAssignee = assigneeName.trim()
      ? sanitizePayeeNameWithoutBankAccount(sanitizeTextForStorage(assigneeName.trim()))
      : null;

    const { error } = await runWithRetry(() =>
      supabase.from('incidents').insert({
        user_id: user.id,
        batch_id: batchId,
        shipment_id: sourceKind === 'shipment' && shipmentId ? shipmentId : null,
        receipt_id: sourceKind === 'warehouse_shortage' && receiptId ? receiptId : null,
        plan_version_id: latestPlanVersion?.id ?? null,
        source_kind: sourceKind,
        title: sanitizeTextForStorage(title.trim()),
        missing_or_damaged_qty: parseOptionalNonNegNumber(missingQty),
        actual_extra_cost: parseOptionalNonNegNumber(actualExtraCost),
        evidence_file_path: uploadedEvidencePath,
        evidence_video_url: evidenceVideoUrl.trim() || null,
        committed_terms_snapshot: frozenSnapshotPreview,
        assignee_name: sanitizedAssignee,
        status: 'open',
      })
    );

    setSaving(false);
    if (error) {
      if (uploadedEvidencePath) {
        await deleteOwnedStorageFile(supabase as never, user.id, uploadedEvidencePath);
      }
      setErr(formatDbError(error));
      return;
    }

    setTitle('');
    setShipmentId('');
    setReceiptId('');
    setMissingQty('');
    setActualExtraCost('');
    setAssigneeName('');
    setEvidenceVideoUrl('');
    setRedactorPages([]);
    setRedactedAttachment(null);
    setShowCreateForm(false);
    setInfo('Đã mở hồ sơ sự cố kèm điều khoản đã chốt.');
    onChanged();
  }

  function startEditCompensation(inc: IncidentRecord) {
    setEditingId(inc.id);
    setEditStatus(inc.status);
    setEditCarrierOffered(
      inc.carrier_offered_amount !== null ? String(inc.carrier_offered_amount) : ''
    );
    setEditShopAccepted(
      inc.shop_accepted_amount !== null ? String(inc.shop_accepted_amount) : ''
    );
    setEditReceivedAmount(
      inc.received_compensation_amount !== null ? String(inc.received_compensation_amount) : ''
    );
    setEditPayoutProofRef(inc.payout_proof_ref ?? '');
    setEditAssignee(inc.assignee_name ?? '');
    setErr(null);
  }

  async function handleSaveCompensation(inc: IncidentRecord) {
    setErr(null);
    setInfo(null);

    const parsedReceived = parseOptionalNonNegNumber(editReceivedAmount);
    if (parsedReceived !== null && parsedReceived > 0 && !editPayoutProofRef.trim()) {
      setErr(
        'Nhập tiền đã nhận cần kèm mã chứng cứ (phiếu thu hoặc lệnh chuyển tiền).'
      );
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    const sanitizedAssignee = editAssignee.trim()
      ? sanitizePayeeNameWithoutBankAccount(sanitizeTextForStorage(editAssignee.trim()))
      : null;

    const { error } = await runWithRetry(() =>
      supabase
        .from('incidents')
        .update({
          status: editStatus,
          carrier_offered_amount: parseOptionalNonNegNumber(editCarrierOffered),
          shop_accepted_amount: parseOptionalNonNegNumber(editShopAccepted),
          received_compensation_amount: parsedReceived,
          payout_proof_ref: editPayoutProofRef.trim()
            ? sanitizeTextForStorage(editPayoutProofRef.trim())
            : null,
          assignee_name: sanitizedAssignee,
        })
        .eq('id', inc.id)
        .eq('user_id', user.id)
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setEditingId(null);
    setInfo('Đã cập nhật trạng thái và 3 lớp bồi thường tách biệt.');
    onChanged();
  }

  async function handleViewEvidence(inc: IncidentRecord) {
    if (!inc.evidence_file_path) return;
    if (signedUrls[inc.id]) {
      window.open(signedUrls[inc.id], '_blank', 'noopener,noreferrer');
      return;
    }
    const supabase = createClient();
    const { data, error } = await supabase.storage
      .from('quote-sources')
      .createSignedUrl(inc.evidence_file_path, 3600);
    if (error || !data?.signedUrl) {
      setErr('Không tạo được liên kết xem ảnh chứng cứ đã che.');
      return;
    }
    setSignedUrls((prev) => ({ ...prev, [inc.id]: data.signedUrl }));
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="space-y-5">
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE6F5] pb-3.5">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0F172A]">
            <FileWarning size={18} className="text-[#A4202E]" />
            <span>Sự cố &amp; bồi hoàn ({summary.totalCount})</span>
            <TermHelpTip
              term="Bồi thường 3 lớp"
              meaning="Tách riêng 3 con số: hãng đề nghị đền, mức shop chấp nhận, và tiền đã nhận thực tế (chỉ cộng vào giá vốn khi có chứng cứ chi trả)."
            />
          </h2>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className={showCreateForm ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
          >
            {showCreateForm ? 'Đóng biểu mẫu' : (<><Plus size={14} /> Mở hồ sơ sự cố</>)}
          </button>
        </div>

        {/* Thống kê tổng hợp 3 lớp bồi thường (chỉ hiện khi có hồ sơ) */}
        {incidents.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-[12px] border border-[#F5C2C7] bg-[#FDECEE]/60 p-3 text-xs">
              <div className="font-semibold text-[#475569]">Hãng đề nghị</div>
              <div className="num mt-1 text-sm font-bold text-[#A4202E]">
                {summary.totalCarrierOfferedCompensation > 0
                  ? formatVND(summary.totalCarrierOfferedCompensation)
                  : 'Chưa có'}
              </div>
            </div>
            <div className="rounded-[12px] border border-[#F5A623]/40 bg-[#FFF4DB]/60 p-3 text-xs">
              <div className="font-semibold text-[#475569]">Shop chấp nhận</div>
              <div className="num mt-1 text-sm font-bold text-[#8A5A00]">
                {summary.totalShopAcceptedCompensation > 0
                  ? formatVND(summary.totalShopAcceptedCompensation)
                  : 'Chưa có'}
              </div>
            </div>
            <div className="rounded-[12px] border border-[#1E8E3E]/40 bg-[#E8F5EC]/60 p-3 text-xs">
              <div className="font-semibold text-[#475569]">Đã nhận thực tế</div>
              <div className="num mt-1 text-sm font-bold text-[#1E8E3E]">
                {summary.totalReceivedCompensation > 0
                  ? formatVND(summary.totalReceivedCompensation)
                  : 'Chưa có'}
              </div>
            </div>
          </div>
        )}

        {summary.warnings.length > 0 && (
          <div className="rounded-[12px] border border-[#A4202E]/40 bg-[#FDECEE] p-3 text-xs text-[#A4202E]">
            {summary.warnings.map((w, idx) => (
              <div key={idx} className="flex items-start gap-1.5">
                <ShieldAlert size={14} className="mt-0.5 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {err && (
          <div className="flex items-start gap-2 rounded-[12px] border border-[#F5C2C7] bg-[#FDECEE] p-3 text-xs font-semibold text-[#A4202E]">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>{err}</span>
          </div>
        )}
        {info && (
          <div className="flex items-start gap-2 rounded-[12px] border border-[#1E8E3E]/40 bg-[#E8F5EC] p-3 text-xs font-semibold text-[#1E8E3E]">
            <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
            <span>{info}</span>
          </div>
        )}

        {/* Form mở hồ sơ sự cố mới (chỉ mở khi bấm nút) */}
        {showCreateForm && (
        <form onSubmit={handleCreateIncident} className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFF] p-4">
          <div className="text-xs font-bold text-[#0F172A]">Mở hồ sơ sự cố mới</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="text-[11px] font-semibold text-[#475569]">Nguồn sự cố</label>
              <select
                className="input mt-1 text-xs"
                value={sourceKind}
                onChange={(e) =>
                  setSourceKind(e.target.value as IncidentRecord['source_kind'])
                }
              >
                <option value="shipment">{SOURCE_KIND_LABELS.shipment}</option>
                <option value="return_order">{SOURCE_KIND_LABELS.return_order}</option>
                <option value="warehouse_shortage">{SOURCE_KIND_LABELS.warehouse_shortage}</option>
              </select>
            </div>

            {sourceKind === 'shipment' && (
              <div>
                <label className="text-[11px] font-semibold text-[#475569]">
                  Gắn vận đơn
                </label>
                <select
                  className="input mt-1 text-xs"
                  value={shipmentId}
                  onChange={(e) => setShipmentId(e.target.value)}
                >
                  <option value="">Chọn kiện hàng (tùy chọn)</option>
                  {shipments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.tracking_code ?? `Shipment ${s.id.slice(0, 8)}`}
                      {s.carrier_name ? ` — ${s.carrier_name}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {sourceKind === 'warehouse_shortage' && (
              <div>
                <label className="text-[11px] font-semibold text-[#475569]">
                  Gắn phiếu kiểm kho
                </label>
                <select
                  className="input mt-1 text-xs"
                  value={receiptId}
                  onChange={(e) => setReceiptId(e.target.value)}
                >
                  <option value="">Chọn phiếu kho (tùy chọn)</option>
                  {receipts.map((r) => (
                    <option key={r.id} value={r.id}>
                      Phiếu {r.id.slice(0, 8)} — Thiếu {r.missing_qty}, lỗi {r.damaged_qty}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-[11px] font-semibold text-[#475569]">
                Người phụ trách (tên / vai trò, không ghi số tài khoản)
              </label>
              <input
                className="input mt-1 text-xs"
                value={assigneeName}
                onChange={(e) => setAssigneeName(e.target.value)}
                placeholder="Ví dụ: nhân viên xử lý đơn"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="text-[11px] font-semibold text-[#475569]">
                Mô tả sự cố *
              </label>
              <input
                className="input mt-1 text-xs"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Mô tả ngắn sự cố (rách thùng, thiếu số lượng...)"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[#475569]">
                Số lượng thiếu / hư hỏng
              </label>
              <input
                className="input mt-1 text-xs"
                type="number"
                min="0"
                step="any"
                value={missingQty}
                onChange={(e) => setMissingQty(e.target.value)}
                placeholder="Để trống nếu chưa đếm xong"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[#475569]">
                Chi phí thực trả phát sinh (VNĐ)
              </label>
              <MoneyInput
                className="input num mt-1 text-xs"
                value={actualExtraCost}
                onValueChange={(val) => setActualExtraCost(val)}
                placeholder="Để trống nếu chưa phát sinh"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[#475569]">
                Liên kết video mở kiện (nếu có)
              </label>
              <input
                className="input mt-1 text-xs"
                type="url"
                value={evidenceVideoUrl}
                onChange={(e) => setEvidenceVideoUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>

          {/* Tải và che ảnh mở kiện trên trình duyệt */}
          <div className="space-y-2 rounded-[10px] border border-dashed border-[#DCE6F5] bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                <Camera size={14} className="text-[#0B47CF]" /> Ảnh mở kiện / biên bản bàn giao
                (bắt buộc che SĐT, thông tin riêng trước khi lưu)
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleEvidenceFilePick}
                className="text-[11px] text-[#475569]"
              />
            </div>

            {redactorPages.length > 0 && (
              <DocumentRedactor
                pages={redactorPages}
                onRedactedReady={(pages) => {
                  setRedactedAttachment(pages[0] ?? null);
                  setErr(null);
                }}
                onClear={() => {
                  setRedactorPages([]);
                  setRedactedAttachment(null);
                }}
              />
            )}

            {redactedAttachment && (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1E8E3E]">
                <ShieldCheck size={14} /> Ảnh đã che vùng riêng tư trên trình duyệt và sẵn sàng lưu vào bucket bảo mật.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
            <span>
              Điều khoản đính kèm tự động: {frozenSnapshotPreview.length} mục từ{' '}
              bản chốt {latestPlanVersion ? `v${latestPlanVersion.version_number}` : '(chưa chốt)'} &amp; cam kết đã xác nhận.
            </span>
            <button type="submit" disabled={saving} className="btn-primary px-4 py-2 text-xs">
              <Plus size={14} /> Lưu hồ sơ sự cố
            </button>
          </div>
        </form>
        )}

        {/* Danh sách sự cố */}
        {incidents.length === 0 && !showCreateForm ? (
          <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
            Chưa có sự cố nào
          </div>
        ) : incidents.length > 0 ? (
          <div className="space-y-3">
            {incidents.map((inc) => {
              const linkedShipment = shipments.find((s) => s.id === inc.shipment_id);
              const isEditing = editingId === inc.id;
              return (
                <div key={inc.id} className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-white p-4 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#0F172A]">{inc.title}</span>
                        <span className="badge bg-[#F5F8FE] text-[#475569]">
                          {SOURCE_KIND_LABELS[inc.source_kind]}
                        </span>
                        <span className="badge bg-[#ECF3FE] text-[#0B47CF]">
                          {STATUS_LABELS[inc.status]}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-[#475569]">
                        {linkedShipment && (
                          <span>
                            Vận đơn: <strong>{linkedShipment.tracking_code ?? linkedShipment.id.slice(0, 8)}</strong>
                          </span>
                        )}
                        {inc.missing_or_damaged_qty !== null && (
                          <span>
                            Thiếu/hư: <strong>{inc.missing_or_damaged_qty}</strong>
                          </span>
                        )}
                        {inc.actual_extra_cost !== null && (
                          <span>
                            Phí phát sinh: <strong>{formatVND(inc.actual_extra_cost)}</strong>
                          </span>
                        )}
                        {inc.assignee_name && (
                          <span>
                            Phụ trách: <strong>{inc.assignee_name}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {inc.evidence_file_path && (
                        <button
                          type="button"
                          onClick={() => handleViewEvidence(inc)}
                          className="btn-ghost px-2.5 py-1 text-[11px]"
                        >
                          <Camera size={13} /> Ảnh mở kiện
                        </button>
                      )}
                      {inc.evidence_video_url && (
                        <a
                          href={inc.evidence_video_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-ghost px-2.5 py-1 text-[11px]"
                        >
                          <Video size={13} /> Video <ExternalLink size={11} />
                        </a>
                      )}
                      {!isEditing && (
                        <>
                          <button
                            type="button"
                            disabled={draftLoadingId === inc.id}
                            onClick={() => handleDraftClaim(inc)}
                            className="btn-ghost px-2.5 py-1 text-[11px] text-[#0B47CF]"
                          >
                            <Sparkles size={13} />{' '}
                            {draftLoadingId === inc.id ? 'Đang soạn...' : 'AI soạn khiếu nại'}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditCompensation(inc)}
                            className="btn-primary px-3 py-1 text-[11px]"
                          >
                            Cập nhật bồi thường
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {claimDrafts[inc.id] && (
                    <div className="space-y-2 rounded-[10px] border border-[#0B47CF]/30 bg-[#ECF3FE]/50 p-3 text-xs">
                      <div className="font-bold text-[#0B47CF]">
                        Bản nháp đối chiếu / khiếu nại ({claimDrafts[inc.id].subject}) — Bạn tự kiểm và gửi
                      </div>
                      <p className="whitespace-pre-wrap rounded-lg bg-white p-2.5 text-[#0F172A]">
                        {claimDrafts[inc.id].messageVi}
                      </p>
                      {claimDrafts[inc.id].questionsToAsk.length > 0 && (
                        <ul className="list-disc pl-4 text-[11px] text-[#475569]">
                          {claimDrafts[inc.id].questionsToAsk.map((q, qIdx) => (
                            <li key={qIdx}>{q}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* 3 cột bồi thường tách biệt */}
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="rounded-[10px] border border-[#DCE6F5] bg-[#F8FAFF] p-2.5">
                      <div className="text-[11px] text-[#475569]">Hãng đề nghị</div>
                      <div className="font-mono font-bold text-[#0F172A]">
                        {inc.carrier_offered_amount !== null
                          ? formatVND(inc.carrier_offered_amount)
                          : 'Chưa ghi nhận'}
                      </div>
                    </div>
                    <div className="rounded-[10px] border border-[#DCE6F5] bg-[#F8FAFF] p-2.5">
                      <div className="text-[11px] text-[#475569]">Shop chấp nhận</div>
                      <div className="font-mono font-bold text-[#0F172A]">
                        {inc.shop_accepted_amount !== null
                          ? formatVND(inc.shop_accepted_amount)
                          : 'Chưa ghi nhận'}
                      </div>
                    </div>
                    <div className="rounded-[10px] border border-[#1E8E3E]/30 bg-[#E8F5EC]/50 p-2.5">
                      <div className="text-[11px] text-[#475569]">Đã nhận (kèm chứng cứ)</div>
                      <div className="font-mono font-bold text-[#1E8E3E]">
                        {inc.received_compensation_amount !== null && inc.payout_proof_ref
                          ? formatVND(inc.received_compensation_amount)
                          : inc.received_compensation_amount !== null
                            ? `${formatVND(inc.received_compensation_amount)} (chờ chứng cứ chi trả)`
                            : 'Chưa nhận'}
                      </div>
                      {inc.payout_proof_ref && (
                        <div className="mt-0.5 text-[10px] text-[#475569]">
                          Chứng từ: <code>{inc.payout_proof_ref}</code>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Điều khoản chốt đã đóng băng */}
                  {inc.committed_terms_snapshot.length > 0 && (
                    <details className="rounded-[10px] bg-[#F5F8FE] px-3 py-2 text-[11px] text-[#475569]">
                      <summary className="cursor-pointer font-semibold text-[#0B47CF]">
                        Xem {inc.committed_terms_snapshot.length} điều khoản đã chốt gắn với sự cố
                      </summary>
                      <ul className="mt-2 list-disc space-y-1 pl-4">
                        {inc.committed_terms_snapshot.map((entry, idx) => (
                          <li key={idx}>
                            {entry.kind === 'plan_version'
                              ? `Phương án chốt v${String(entry.version_number ?? '')} — ${String(entry.selected_supplier_name ?? 'NCC')} (Tổng đã biết: ${entry.locked_total_known ? formatVND(Number(entry.locked_total_known)) : 'Chưa ghi nhận'})`
                              : `${String(entry.clause_text ?? '')} (${String(entry.source_ref ?? 'Không rõ nguồn')})`}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {isEditing && (
                    <div className="space-y-3 rounded-[10px] border border-[#0B47CF]/30 bg-[#ECF3FE]/40 p-3">
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                          <label className="text-[11px] font-semibold text-[#475569]">Trạng thái</label>
                          <select
                            className="input mt-1 text-xs"
                            value={editStatus}
                            onChange={(e) =>
                              setEditStatus(e.target.value as IncidentRecord['status'])
                            }
                          >
                            {Object.entries(STATUS_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-[#475569]">
                            Người phụ trách
                          </label>
                          <input
                            className="input mt-1 text-xs"
                            value={editAssignee}
                            onChange={(e) => setEditAssignee(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-[#475569]">
                            Hãng đề nghị đền (VNĐ)
                          </label>
                          <MoneyInput
                            className="input num mt-1 text-xs"
                            value={editCarrierOffered}
                            onValueChange={(val) => setEditCarrierOffered(val)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-[#475569]">
                            Shop chấp nhận (VNĐ)
                          </label>
                          <MoneyInput
                            className="input num mt-1 text-xs"
                            value={editShopAccepted}
                            onValueChange={(val) => setEditShopAccepted(val)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-[#475569]">
                            Đã nhận thực tế (VNĐ)
                          </label>
                          <MoneyInput
                            className="input num mt-1 text-xs"
                            value={editReceivedAmount}
                            onValueChange={(val) => setEditReceivedAmount(val)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-[#475569]">
                            Chứng cứ chi trả (bắt buộc nếu đã nhận)
                          </label>
                          <input
                            className="input mt-1 text-xs"
                            value={editPayoutProofRef}
                            onChange={(e) => setEditPayoutProofRef(e.target.value)}
                            placeholder="Mã giao dịch / phiếu thu / UNC"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="btn-ghost px-3 py-1 text-xs"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleSaveCompensation(inc)}
                          className="btn-primary px-3 py-1 text-xs"
                        >
                          Lưu thay đổi
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
