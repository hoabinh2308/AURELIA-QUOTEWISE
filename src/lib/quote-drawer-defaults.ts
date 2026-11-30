import type { Batch, DocType } from '@/types/database';

export type DocTypeSelection = 'auto' | DocType;

export const DOC_TYPE_OPTIONS: { value: DocType; label: string; shortLabel: string }[] = [
  { value: 'supplier_quote', label: 'Báo giá hàng hóa (xưởng / mua hộ)', shortLabel: 'Báo giá hàng hóa' },
  { value: 'freight_rate', label: 'Bảng cước vận chuyển dạng chữ', shortLabel: 'Bảng cước vận chuyển' },
  { value: 'invoice', label: 'Hóa đơn thương mại / GTGT', shortLabel: 'Hóa đơn thương mại / GTGT' },
  { value: 'contract', label: 'Hợp đồng hoặc phụ lục', shortLabel: 'Hợp đồng hoặc phụ lục' },
  { value: 'order_screenshot', label: 'Ảnh đơn hàng', shortLabel: 'Ảnh đơn hàng' },
  { value: 'settlement', label: 'Sao kê quyết toán sàn', shortLabel: 'Sao kê quyết toán sàn' },
  { value: 'other', label: 'Tài liệu khác', shortLabel: 'Tài liệu khác' },
];

const VALID_DOC_TYPES = new Set<string>(DOC_TYPE_OPTIONS.map((o) => o.value));

export function isValidDocType(value: unknown): value is DocType {
  return typeof value === 'string' && VALID_DOC_TYPES.has(value);
}

export function getDocTypeShortLabel(docType: DocType): string {
  return DOC_TYPE_OPTIONS.find((o) => o.value === docType)?.shortLabel ?? 'Báo giá hàng hóa';
}

/**
 * Trích xuất mã đợt nhập khi ngăn kéo được mở từ đường dẫn /batches/[id].
 */
export function parseBatchIdFromPathname(pathname: string | null | undefined): string | null {
  if (!pathname) return null;
  const match = pathname.match(/^\/batches\/([^/?#]+)/);
  if (!match || !match[1] || match[1] === 'new') return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Chọn đích lưu mặc định cho ngăn kéo báo giá:
 * - Nếu đang sửa báo giá đã có: giữ nguyên đợt của báo giá đó (hoặc Hộp chờ).
 * - Nếu mở từ /batches/[id] (defaultBatchId có giá trị): dùng đợt đang mở.
 * - Nếu không: chọn đợt trạng thái 'open' (Đang thu thập) cập nhật gần nhất.
 * - Nếu chưa có đợt nào đang thu thập: Hộp chờ ('').
 */
export function resolveDefaultBatchId(params: {
  isEditingQuote?: boolean;
  existingQuoteBatchId?: string | null;
  defaultBatchId?: string | null;
  batches: Array<Pick<Batch, 'id' | 'status' | 'updated_at'>>;
}): string {
  if (params.isEditingQuote) {
    return params.existingQuoteBatchId ?? '';
  }
  if (params.defaultBatchId) {
    return params.defaultBatchId;
  }
  const openBatches = params.batches
    .filter((b) => b.status === 'open')
    .sort((a, b) => {
      const ta = Date.parse(a.updated_at || '') || 0;
      const tb = Date.parse(b.updated_at || '') || 0;
      return tb - ta;
    });
  return openBatches[0]?.id ?? '';
}

export function buildExtractionInputSignature(
  rawText: string,
  attachmentBase64?: string | null
): string {
  const textPart = rawText.trim();
  const filePart = attachmentBase64
    ? `${attachmentBase64.length}:${attachmentBase64.slice(0, 32)}:${attachmentBase64.slice(-16)}`
    : '';
  return `${textPart}::${filePart}`;
}

export function extractDocTypeFromApiResponse(response: {
  classification?: { doc_type?: unknown };
  docType?: unknown;
}): DocType | null {
  if (isValidDocType(response.classification?.doc_type)) {
    return response.classification.doc_type;
  }
  if (isValidDocType(response.docType)) {
    return response.docType;
  }
  return null;
}

export interface AutoDetectResult {
  docType: DocType;
  ranClassify: boolean;
  fellBackToDefault: boolean;
}

/**
 * Xác định loại tài liệu trước khi gọi tác vụ bóc tách:
 * - Nếu người dùng đã chọn tay (hoặc override): bỏ qua classifyOnly.
 * - Nếu chế độ 'auto' và đã phân loại đúng dữ liệu hiện tại: dùng lại, không gọi AI 2 lần.
 * - Nếu chế độ 'auto' chưa phân loại: gọi classifyOnly; nếu lỗi thì mặc định 'supplier_quote'.
 */
export async function resolveDocTypeForExtraction(params: {
  selection: DocTypeSelection;
  overrideDocType?: DocType;
  cachedSignature: string | null;
  currentSignature: string;
  cachedDetectedDocType: DocType | null;
  runClassifyOnly: () => Promise<DocType | null>;
}): Promise<AutoDetectResult> {
  if (params.overrideDocType) {
    return {
      docType: params.overrideDocType,
      ranClassify: false,
      fellBackToDefault: false,
    };
  }

  if (params.selection !== 'auto') {
    return {
      docType: params.selection,
      ranClassify: false,
      fellBackToDefault: false,
    };
  }

  if (
    params.cachedDetectedDocType &&
    params.cachedSignature &&
    params.cachedSignature === params.currentSignature
  ) {
    return {
      docType: params.cachedDetectedDocType,
      ranClassify: false,
      fellBackToDefault: false,
    };
  }

  try {
    const detected = await params.runClassifyOnly();
    if (isValidDocType(detected)) {
      return {
        docType: detected,
        ranClassify: true,
        fellBackToDefault: false,
      };
    }
  } catch {
    // Fallback an toàn về Báo giá hàng hóa bên dưới
  }

  return {
    docType: 'supplier_quote',
    ranClassify: true,
    fellBackToDefault: true,
  };
}
