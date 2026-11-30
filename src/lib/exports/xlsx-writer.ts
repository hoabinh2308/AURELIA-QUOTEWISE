import type { QuoteEvaluationResult } from '@/lib/economics-engine';
import type { PlanVersion } from '@/types/database';

export type XlsxCellValue = string | number | null | undefined;

export interface XlsxSheetInput {
  name: string;
  rows: XlsxCellValue[][];
}

function escapeXml(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(raw: string, fallbackIndex: number): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, ' ').trim();
  const base = cleaned || `Trang ${fallbackIndex}`;
  return base.slice(0, 31);
}

function colIndexToLetter(index: number): string {
  let n = index;
  let s = '';
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

function buildWorksheetXml(rows: XlsxCellValue[][]): string {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rowNum = rIdx + 1;
      const styleAttr = rIdx === 0 ? ' s="1"' : '';
      const cellXml = cells
        .map((val, cIdx) => {
          if (val === null || val === undefined || val === '') return '';
          const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(
            String(val)
          )}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      return `<row r="${rowNum}">${cellXml}</row>`;
    })
    .join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${rowXml}</sheetData>` +
    '</worksheet>'
  );
}

let cachedCrcTable: Uint32Array | null = null;
function getCrc32Table(): Uint32Array {
  if (cachedCrcTable) return cachedCrcTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  cachedCrcTable = table;
  return table;
}

function crc32(bytes: Uint8Array): number {
  const table = getCrc32Table();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE method
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

/**
 * Tạo tệp Excel OOXML (.xlsx) chuẩn mở được trực tiếp trên Excel, Google Sheets, LibreOffice.
 */
export function createXlsxWorkbook(sheets: XlsxSheetInput[]): Uint8Array {
  const safeSheets = (sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [['']] }]).map(
    (sheet, idx) => ({
      name: sanitizeSheetName(sheet.name, idx + 1),
      rows: sheet.rows,
    })
  );

  const contentTypeOverrides = safeSheets
    .map(
      (_s, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    contentTypeOverrides +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookSheetsXml = safeSheets
    .map(
      (s, idx) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    )
    .join('');

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${workbookSheetsXml}</sheets>` +
    '</workbook>';

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    safeSheets
      .map(
        (_s, idx) =>
          `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
    '</styleSheet>';

  const zipFiles: Array<{ name: string; content: string }> = [
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
  ];

  safeSheets.forEach((s, idx) => {
    zipFiles.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      content: buildWorksheetXml(s.rows),
    });
  });

  return buildStoredZip(zipFiles);
}

export interface ExportBatchInput {
  id: string;
  title: string;
  product_name: string;
  unit_label: string;
  target_quantity?: number;
  max_deposit_budget?: number | null;
  status?: string;
  selected_quote_id?: string | null;
  selection_note?: string | null;
}

export interface ExportQuoteInput {
  id: string;
  supplier_name: string;
  currency?: string;
  unit_price: number | null;
  moq: number | null;
  price_basis?: string;
  commercial_risk_flags?: Array<{ category: string; warning: string }>;
  ai_ambiguities?: Array<{ field: string; suggested_question: string }>;
  user_notes?: string | null;
}

export function buildComparisonWorkbook(params: {
  batch: ExportBatchInput;
  quotes: ReadonlyArray<ExportQuoteInput>;
  results: ReadonlyArray<QuoteEvaluationResult>;
}): Uint8Array {
  const { batch, quotes, results } = params;
  const quoteById = new Map(quotes.map((q) => [q.id, q]));

  const sheet1Rows: XlsxCellValue[][] = [
    [
      'Nhà cung cấp',
      'Trạng thái xác nhận',
      'Số lượng áp dụng',
      'Đơn giá gốc',
      'Tiền tệ',
      'Điểm nhận giá',
      'Phải chuyển hôm nay (VNĐ)',
      'Tổng đã biết (VNĐ)',
      'Còn trả sau (VNĐ)',
      'Giá vốn / ĐVT (VNĐ)',
      'Lệch trần chuyển ngày (VNĐ)',
      'Điểm còn thiếu để chốt',
    ],
  ];

  for (const r of results) {
    const q = quoteById.get(r.quoteId);
    sheet1Rows.push([
      r.supplierName,
      r.confirmationState === 'confirmed' ? 'Đã xác nhận đủ' : 'Chờ xác nhận',
      r.effectiveQuantity,
      q?.unit_price ?? 'Chưa có',
      q?.currency ?? 'VND',
      q?.price_basis ?? 'unknown',
      r.cashRequiredToday ?? 'Chưa đủ dữ liệu',
      r.totalKnownCost ?? 'Chưa đủ dữ liệu',
      r.remainingPayableLater ?? 'Chưa đủ dữ liệu',
      r.landedCostPerUnit ?? 'Chưa đủ dữ liệu',
      r.capDelta ?? 'Chưa đặt trần',
      r.missingItems.length > 0 ? r.missingItems.join('; ') : 'Đủ điều kiện',
    ]);
  }

  const sheet2Rows: XlsxCellValue[][] = [
    ['Nhà cung cấp', 'Mục rủi ro / Câu hỏi mở', 'Chi tiết từ báo giá / Ghi chú'],
  ];
  for (const q of quotes) {
    for (const f of q.commercial_risk_flags ?? []) {
      sheet2Rows.push([q.supplier_name, `Rủi ro: ${f.category}`, f.warning]);
    }
    for (const a of q.ai_ambiguities ?? []) {
      sheet2Rows.push([q.supplier_name, `Cần hỏi (${a.field})`, a.suggested_question]);
    }
    if (q.user_notes) {
      sheet2Rows.push([q.supplier_name, 'Ghi chú chủ shop', q.user_notes]);
    }
  }

  return createXlsxWorkbook([
    { name: 'So sánh phương án', rows: sheet1Rows },
    { name: 'Rủi ro & Cần hỏi', rows: sheet2Rows },
  ]);
}

export interface ExportCommitmentInput {
  id: string;
  category: string;
  title: string;
  commitment_text: string;
  source_ref: string | null;
  confirmed_by_user: boolean;
}

export interface ExportDocumentInput {
  id: string;
  title: string;
  status: string;
  required_before_deposit: boolean;
}

export function buildFinalizedOrderWorkbook(params: {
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
}): { ok: true; bytes: Uint8Array } | { ok: false; error: string } {
  const { batch, frozenVersion, commitments, documents } = params;
  if (!frozenVersion || batch.status !== 'selected' || !batch.selected_quote_id) {
    return {
      ok: false,
      error:
        'Chỉ xuất được Đơn đặt hàng đã chốt sau khi chốt chọn xưởng và có bản đóng băng (plan_versions).',
    };
  }

  const sq = frozenVersion.snapshot_quote as Record<string, XlsxCellValue>;
  const sa = frozenVersion.snapshot_assumptions as Record<string, XlsxCellValue>;
  const se = frozenVersion.snapshot_evaluation as Record<string, XlsxCellValue>;

  const poRows: XlsxCellValue[][] = [
    ['Hạng mục', 'Giá trị đóng băng theo bản chốt'],
    ['Tài liệu', `Đơn đặt hàng đã chốt — Phiên bản v${frozenVersion.version_number}`],
    ['Đợt nhập', batch.title],
    ['Mặt hàng', batch.product_name],
    ['Đơn vị tính', sa.unit_label ?? batch.unit_label],
    ['Số lượng đặt chốt', sa.target_quantity ?? batch.target_quantity ?? 'Chưa có'],
    ['Nhà cung cấp được chọn', sq.supplier_name ?? 'Chưa rõ'],
    ['Đơn giá chốt', sq.unit_price ?? 'Chưa có'],
    ['Tiền tệ', sq.currency ?? 'VND'],
    ['MOQ', sq.moq ?? 'Chưa có'],
    ['Phí vận chuyển chốt', sq.shipping_fee ?? 'Chưa có'],
    ['Tỷ lệ cọc (%)', sq.deposit_percent ?? 'Chưa có'],
    ['Cơ sở cọc', sq.deposit_base ?? 'unconfirmed'],
    ['Điểm nhận giá', sq.price_basis ?? 'unknown'],
    ['Ngày giao dự kiến', sq.estimated_delivery_date ?? 'Chưa có'],
    ['Phải chuyển hôm nay (VNĐ)', se.cashRequiredToday ?? 'Chưa có'],
    ['Tổng chi phí đã biết (VNĐ)', se.totalKnownCost ?? 'Chưa có'],
    ['Giá vốn / ĐVT (VNĐ)', se.landedCostPerUnit ?? 'Chưa có'],
    ['Còn trả sau (VNĐ)', se.remainingPayableLater ?? 'Chưa có'],
    ['Ghi chú quyết định chốt', frozenVersion.selection_note ?? batch.selection_note ?? 'Không có'],
    ['Thời điểm đóng băng', frozenVersion.created_at],
  ];

  // Chỉ đưa cam kết ĐÃ XÁC NHẬN vào PO chính thức (Luật D/E)
  const confirmedCommitments = commitments.filter((c) => c.confirmed_by_user === true);
  const termsRows: XlsxCellValue[][] = [
    ['Nhóm', 'Tiêu đề / Tên', 'Trạng thái / Nội dung chi tiết', 'Nguồn đối chiếu'],
  ];
  for (const d of documents) {
    termsRows.push([
      'Chứng từ',
      d.title,
      `${d.status}${d.required_before_deposit ? ' (Bắt buộc trước cọc)' : ''}`,
      'Hồ sơ đợt',
    ]);
  }
  for (const c of confirmedCommitments) {
    termsRows.push([`Cam kết (${c.category})`, c.title, c.commitment_text, c.source_ref ?? 'Đã xác nhận']);
  }

  return {
    ok: true,
    bytes: createXlsxWorkbook([
      { name: 'Đơn đặt hàng đã chốt', rows: poRows },
      { name: 'Chứng từ & Cam kết', rows: termsRows },
    ]),
  };
}

export function triggerXlsxDownload(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
