import type { ExportBatchInput, ExportCommitmentInput, ExportDocumentInput } from './xlsx-writer';
import type { PlanVersion } from '@/types/database';

export function escapeHtml(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return `${val.toLocaleString('vi-VN')} đ`;
  }
  return 'Chưa có';
}

const PRINT_STYLES = `
  @page { size: A4; margin: 14mm; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #0B1321; margin: 0; font-size: 12px; line-height: 1.45; }
  h1 { font-size: 18px; margin: 0 0 6px; color: #0B1321; }
  h2 { font-size: 14px; margin: 16px 0 8px; color: #0B47CF; border-bottom: 1px solid #DCE6F5; padding-bottom: 4px; }
  .meta { color: #475569; margin-bottom: 14px; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #CBD5E1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #F5F8FE; font-weight: 700; color: #0B1321; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .note { margin-top: 14px; padding: 10px; background: #F5F8FE; border: 1px solid #DCE6F5; border-radius: 6px; }
`;

export interface PrintableComparisonResultRow {
  quoteId: string;
  supplierName: string;
  confirmationState: 'confirmed' | 'pending_confirmation';
  effectiveQuantity: number;
  appliedUnitPrice: number | null;
  cashRequiredToday: number | null;
  totalKnownCost: number | null;
  landedCostPerUnit: number | null;
  remainingPayableLater: number | null;
  missingItems: string[];
}

export function buildPrintableComparisonHtml(params: {
  batch: Pick<ExportBatchInput, 'id' | 'title' | 'product_name' | 'unit_label'>;
  results: ReadonlyArray<PrintableComparisonResultRow>;
}): string {
  const { batch, results } = params;

  const rowsHtml = results
    .map(
      (r) => `
      <tr>
        <td><b>${escapeHtml(r.supplierName)}</b></td>
        <td>${r.confirmationState === 'confirmed' ? 'Đã xác nhận' : 'Chờ xác nhận'}</td>
        <td class="num">${escapeHtml(r.effectiveQuantity)}</td>
        <td class="num">${fmtMoney(r.cashRequiredToday)}</td>
        <td class="num">${fmtMoney(r.totalKnownCost)}</td>
        <td class="num">${fmtMoney(r.remainingPayableLater)}</td>
        <td class="num">${fmtMoney(r.landedCostPerUnit)}</td>
        <td>${r.missingItems.length > 0 ? escapeHtml(r.missingItems.join('; ')) : 'Đủ điều kiện'}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Bảng đối chiếu phương án - ${escapeHtml(batch.title)}</title>
  <style>${PRINT_STYLES}</style>
</head>
<body>
  <h1>Bảng đối chiếu phương án nhập hàng</h1>
  <div class="meta">Đợt: <b>${escapeHtml(batch.title)}</b> · Mặt hàng: ${escapeHtml(
    batch.product_name
  )} (${escapeHtml(batch.unit_label)})</div>
  <table>
    <thead>
      <tr>
        <th>Nhà cung cấp</th>
        <th>Trạng thái</th>
        <th class="num">SL áp dụng</th>
        <th class="num">Phải chuyển hôm nay</th>
        <th class="num">Tổng đã biết</th>
        <th class="num">Còn trả sau</th>
        <th class="num">Giá vốn / ĐVT</th>
        <th>Điểm còn thiếu</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;
}

export function buildPrintableFinalizedPoHtml(params: {
  batch: ExportBatchInput;
  frozenVersion: (Pick<
    PlanVersion,
    | 'id'
    | 'version_number'
    | 'selection_note'
    | 'snapshot_quote'
    | 'snapshot_assumptions'
    | 'snapshot_evaluation'
    | 'snapshot_raw_message'
    | 'created_at'
  > &
    Partial<PlanVersion>) | null;
  commitments: ReadonlyArray<ExportCommitmentInput>;
  documents: ReadonlyArray<ExportDocumentInput>;
}): { ok: true; html: string } | { ok: false; error: string } {
  const { batch, frozenVersion, commitments, documents } = params;
  if (!frozenVersion || batch.status !== 'selected' || !batch.selected_quote_id) {
    return {
      ok: false,
      error:
        'Chỉ xuất PDF Đơn đặt hàng đã chốt sau khi chốt xưởng và tạo bản đóng băng bất biến (plan_versions).',
    };
  }

  const sq = frozenVersion.snapshot_quote as Record<string, unknown>;
  const sa = frozenVersion.snapshot_assumptions as Record<string, unknown>;
  const se = frozenVersion.snapshot_evaluation as Record<string, unknown>;
  const confirmedCommitments = commitments.filter((c) => c.confirmed_by_user === true);

  const docsHtml =
    documents.length === 0
      ? '<p>Chưa có chứng từ đính kèm trong đợt.</p>'
      : `<table><thead><tr><th>Chứng từ</th><th>Trạng thái</th><th>Bắt buộc trước cọc</th></tr></thead><tbody>${documents
          .map(
            (d) =>
              `<tr><td>${escapeHtml(d.title)}</td><td>${escapeHtml(d.status)}</td><td>${
                d.required_before_deposit ? 'Có' : 'Không'
              }</td></tr>`
          )
          .join('')}</tbody></table>`;

  const comHtml =
    confirmedCommitments.length === 0
      ? '<p>Chưa có cam kết đã xác nhận.</p>'
      : `<table><thead><tr><th>Nhóm</th><th>Nội dung cam kết đã xác nhận</th><th>Nguồn</th></tr></thead><tbody>${confirmedCommitments
          .map(
            (c) =>
              `<tr><td>${escapeHtml(c.category)} — ${escapeHtml(c.title)}</td><td>${escapeHtml(
                c.commitment_text
              )}</td><td>${escapeHtml(c.source_ref ?? 'Đã xác nhận')}</td></tr>`
          )
          .join('')}</tbody></table>`;

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Đơn đặt hàng đã chốt v${frozenVersion.version_number} - ${escapeHtml(batch.title)}</title>
  <style>${PRINT_STYLES}</style>
</head>
<body>
  <h1>Đơn đặt hàng đã chốt (Phiên bản đóng băng v${frozenVersion.version_number})</h1>
  <div class="meta">Đợt: <b>${escapeHtml(batch.title)}</b> · Mặt hàng: ${escapeHtml(
    batch.product_name
  )} · Đóng băng lúc: ${escapeHtml(frozenVersion.created_at)}</div>

  <h2>1. Thông số thương mại lúc chốt</h2>
  <table>
    <tbody>
      <tr><th>Nhà cung cấp</th><td><b>${escapeHtml(sq.supplier_name ?? 'Chưa rõ')}</b></td></tr>
      <tr><th>Số lượng đặt chốt</th><td>${escapeHtml(
        sa.target_quantity ?? batch.target_quantity ?? 'Chưa có'
      )} ${escapeHtml(sa.unit_label ?? batch.unit_label)}</td></tr>
      <tr><th>Đơn giá chốt</th><td>${escapeHtml(sq.unit_price ?? 'Chưa có')} ${escapeHtml(
    sq.currency ?? 'VND'
  )}</td></tr>
      <tr><th>Phí vận chuyển</th><td>${escapeHtml(sq.shipping_fee ?? 'Chưa có')}</td></tr>
      <tr><th>Điều kiện cọc</th><td>${escapeHtml(sq.deposit_percent ?? 'Chưa có')}% (${escapeHtml(
    sq.deposit_base ?? 'unconfirmed'
  )})</td></tr>
      <tr><th>Phải chuyển hôm nay</th><td><b>${fmtMoney(se.cashRequiredToday)}</b></td></tr>
      <tr><th>Tổng chi phí đã biết</th><td><b>${fmtMoney(se.totalKnownCost)}</b></td></tr>
      <tr><th>Còn trả sau</th><td>${fmtMoney(se.remainingPayableLater)}</td></tr>
      <tr><th>Giá vốn / đơn vị</th><td><b>${fmtMoney(se.landedCostPerUnit)}</b></td></tr>
    </tbody>
  </table>

  <h2>2. Hồ sơ chứng từ đối chiếu</h2>
  ${docsHtml}

  <h2>3. Sổ cam kết đã xác nhận</h2>
  ${comHtml}

  <div class="note">
    <b>Ghi chú chốt:</b> ${escapeHtml(
      frozenVersion.selection_note ?? batch.selection_note ?? 'Không có ghi chú'
    )}
  </div>
</body>
</html>`;

  return { ok: true, html };
}

let activePrintIframe: HTMLIFrameElement | null = null;

export function openPrintWindowWithHtml(html: string): boolean {
  if (typeof document === 'undefined') return false;

  try {
    if (activePrintIframe && activePrintIframe.parentNode) {
      activePrintIframe.parentNode.removeChild(activePrintIframe);
      activePrintIframe = null;
    }

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);
    activePrintIframe = iframe;

    const frameDoc = iframe.contentDocument ?? iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin) {
      return false;
    }

    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();

    const triggerPrint = () => {
      try {
        frameWin.focus();
        frameWin.print();
      } catch {
        // Bỏ qua nếu môi trường test không hỗ trợ print()
      }
    };

    const cleanup = () => {
      if (activePrintIframe === iframe && iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
        activePrintIframe = null;
      }
    };
    frameWin.addEventListener?.('afterprint', cleanup, { once: true });

    setTimeout(triggerPrint, 120);
    return true;
  } catch {
    return false;
  }
}
