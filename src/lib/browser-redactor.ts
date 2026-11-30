import type { DocType } from '@/types/database';

export type RedactionLabel =
  | 'phone'
  | 'bank_account'
  | 'tax_id'
  | 'personal_name'
  | 'other';

export const REDACTION_LABEL_META: Record<RedactionLabel, string> = {
  phone: 'SĐT',
  bank_account: 'Số tài khoản',
  tax_id: 'Mã số thuế',
  personal_name: 'Tên cá nhân',
  other: 'Vùng riêng tư khác',
};

export interface RedactionBox {
  id: string;
  pageIndex: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  label: RedactionLabel;
}

export interface PreparedAttachment {
  mimeType: string;
  base64: string;
  redactedInBrowser: boolean;
  redactionBoxCount?: number;
}

export const SENSITIVE_DOC_TYPES: ReadonlySet<DocType> = new Set([
  'invoice',
  'contract',
  'order_screenshot',
]);

/**
 * Chuẩn hóa tọa độ kéo khung che trên canvas thành tỷ lệ [0, 1] độc lập kích thước hiển thị.
 */
export function normalizeRedactionRect(params: {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  canvasWidth: number;
  canvasHeight: number;
  pageIndex: number;
  label: RedactionLabel;
  id?: string;
}): RedactionBox {
  const safeW = Math.max(1, params.canvasWidth);
  const safeH = Math.max(1, params.canvasHeight);
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));

  const x1 = clamp(params.startX, safeW);
  const y1 = clamp(params.startY, safeH);
  const x2 = clamp(params.endX, safeW);
  const y2 = clamp(params.endY, safeH);

  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);

  return {
    id: params.id ?? `red-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    pageIndex: params.pageIndex,
    xPct: left / safeW,
    yPct: top / safeH,
    wPct: width / safeW,
    hPct: height / safeH,
    label: params.label,
  };
}

/**
 * Vẽ đè các khối màu đặc trực tiếp lên Canvas 2D context để loại bỏ vĩnh viễn điểm ảnh nhạy cảm.
 */
export function drawRedactionBoxesOnContext(
  ctx: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'> & { font?: string; fillText?: CanvasRenderingContext2D['fillText'] },
  boxes: RedactionBox[],
  width: number,
  height: number
): void {
  for (const box of boxes) {
    const x = Math.round(box.xPct * width);
    const y = Math.round(box.yPct * height);
    const w = Math.max(2, Math.round(box.wPct * width));
    const h = Math.max(2, Math.round(box.hPct * height));

    ctx.fillStyle = '#0B1321';
    ctx.fillRect(x, y, w, h);
  }
}

/**
 * Kết xuất ảnh đã che phẳng trên trình duyệt (PNG base64 + dataUrl), xóa bỏ hoàn toàn pixel gốc dưới khung che.
 */
export async function flattenImageWithRedactions(params: {
  sourceDataUrl: string;
  boxes: RedactionBox[];
}): Promise<{ base64: string; dataUrl: string; mimeType: 'image/png' }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Không khởi tạo được canvas trình duyệt để che ảnh.'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      drawRedactionBoxesOnContext(ctx, params.boxes, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1] ?? '';
      resolve({ base64, dataUrl, mimeType: 'image/png' });
    };
    img.onerror = () => reject(new Error('Không đọc được ảnh để che thông tin.'));
    img.src = params.sourceDataUrl;
  });
}

export const FILE_REDACTION_BLOCK_MESSAGE =
  'Hãy che SĐT, số tài khoản, tên người trên ảnh rồi bấm tạo ảnh đã che, hoặc xác nhận tài liệu không có thông tin cá nhân.';

export const REDACTED_IMAGE_REVIEW_REMINDER =
  'Kiểm tra lại: ảnh còn thấy SĐT, số tài khoản, tên người không?';

export interface FileRedactionGateInput {
  hasFile: boolean;
  hasText: boolean;
  boxCount: number;
  hasFlattenedImage: boolean;
  isFlattenedStale: boolean;
  declaredNoPii: boolean;
}

export interface FileRedactionGateResult {
  canAnalyze: boolean;
  hasFreshRedactedImage: boolean;
  hasValidNoPiiDeclaration: boolean;
  canConfirmRedactedCheckbox: boolean;
  canToggleNoPiiCheckbox: boolean;
  reason:
    | 'ok'
    | 'empty_input'
    | 'missing_redaction'
    | 'boxes_not_flattened'
    | 'flattened_stale';
  errorMessage: string | null;
}

/**
 * Hàm quyết định điều kiện bật/tắt nút "Phân tích bằng AI" và lớp chặn trước khi gửi tệp ảnh/PDF.
 * Với tệp ảnh/PDF, chỉ cho phép gửi khi:
 * (a) có >= 1 vùng che, đã tạo ảnh phẳng đã che và ảnh còn mới (chưa đổi vùng che sau lần tạo cuối); HOẶC
 * (b) người dùng chọn xác nhận riêng "Tài liệu này không có thông tin cá nhân" khi chưa có vùng che nào.
 */
export function evaluateFileRedactionGate(
  input: FileRedactionGateInput
): FileRedactionGateResult {
  if (!input.hasFile) {
    if (!input.hasText) {
      return {
        canAnalyze: false,
        hasFreshRedactedImage: false,
        hasValidNoPiiDeclaration: false,
        canConfirmRedactedCheckbox: false,
        canToggleNoPiiCheckbox: false,
        reason: 'empty_input',
        errorMessage: 'Chưa có nội dung báo giá để phân tích.',
      };
    }
    return {
      canAnalyze: true,
      hasFreshRedactedImage: false,
      hasValidNoPiiDeclaration: false,
      canConfirmRedactedCheckbox: false,
      canToggleNoPiiCheckbox: false,
      reason: 'ok',
      errorMessage: null,
    };
  }

  const safeBoxCount = Math.max(0, Math.floor(input.boxCount));
  const hasFreshRedactedImage =
    safeBoxCount > 0 && input.hasFlattenedImage && !input.isFlattenedStale;
  const canToggleNoPiiCheckbox = safeBoxCount === 0;
  const hasValidNoPiiDeclaration = input.declaredNoPii && safeBoxCount === 0;
  const canConfirmRedactedCheckbox = hasFreshRedactedImage;

  if (hasFreshRedactedImage || hasValidNoPiiDeclaration) {
    return {
      canAnalyze: true,
      hasFreshRedactedImage,
      hasValidNoPiiDeclaration,
      canConfirmRedactedCheckbox,
      canToggleNoPiiCheckbox,
      reason: 'ok',
      errorMessage: null,
    };
  }

  const reason: FileRedactionGateResult['reason'] = input.isFlattenedStale
    ? 'flattened_stale'
    : safeBoxCount > 0
      ? 'boxes_not_flattened'
      : 'missing_redaction';

  return {
    canAnalyze: false,
    hasFreshRedactedImage: false,
    hasValidNoPiiDeclaration: false,
    canConfirmRedactedCheckbox: false,
    canToggleNoPiiCheckbox,
    reason,
    errorMessage: FILE_REDACTION_BLOCK_MESSAGE,
  };
}

/**
 * Rào chắn tuyệt đối ở client trước khi gọi mạng (Luật F & Ca 1B extra):
 * Bản PDF thô hoặc ảnh chưa qua bước che trên trình duyệt KHÔNG BAO GIỜ được rời máy người dùng.
 */
export async function dispatchRedactedExtraction<TRes = Record<string, unknown>>(params: {
  rawText: string;
  docType: DocType;
  batchUnitLabel?: string | null;
  attachment?: PreparedAttachment | null;
  hasFile?: boolean;
  isFlattenedStale?: boolean;
  declaredNoPii?: boolean;
  filePiiRedactedConfirmed: boolean;
  sendRequest: (payload: Record<string, unknown>) => Promise<TRes>;
}): Promise<{ ok: true; response: TRes } | { ok: false; error: string }> {
  const { attachment } = params;

  if (params.hasFile && !attachment) {
    return {
      ok: false,
      error: FILE_REDACTION_BLOCK_MESSAGE,
    };
  }

  if (!params.rawText.trim() && !attachment) {
    return { ok: false, error: 'Chưa có nội dung báo giá để phân tích.' };
  }

  if (attachment) {
    if (attachment.mimeType === 'application/pdf') {
      return {
        ok: false,
        error:
          'Tệp PDF gốc không được gửi lên máy chủ. Hãy chuyển sang ảnh từng trang ngay trên trình duyệt và áp dụng che vùng nhạy cảm trước.',
      };
    }

    if (!attachment.mimeType.startsWith('image/')) {
      return { ok: false, error: 'Chỉ cho phép gửi ảnh PNG/JPG/WEBP đã che thông tin.' };
    }

    if (!attachment.redactedInBrowser) {
      return {
        ok: false,
        error: FILE_REDACTION_BLOCK_MESSAGE,
      };
    }

    if (params.isFlattenedStale) {
      return {
        ok: false,
        error: FILE_REDACTION_BLOCK_MESSAGE,
      };
    }

    const hasRedactionBoxes = (attachment.redactionBoxCount ?? 0) > 0;
    const isValidNoPii = params.declaredNoPii === true && !hasRedactionBoxes;
    if (!hasRedactionBoxes && !isValidNoPii) {
      return {
        ok: false,
        error: FILE_REDACTION_BLOCK_MESSAGE,
      };
    }

    if (!params.filePiiRedactedConfirmed && !isValidNoPii) {
      return {
        ok: false,
        error: FILE_REDACTION_BLOCK_MESSAGE,
      };
    }
  }

  const response = await params.sendRequest({
    rawText: params.rawText,
    docType: params.docType,
    batchUnitLabel: params.batchUnitLabel ?? null,
    maskPII: true,
    fileBase64: attachment?.base64,
    mimeType: attachment?.mimeType,
    filePiiRedactedConfirmed: Boolean(
      params.filePiiRedactedConfirmed || (attachment && params.declaredNoPii === true)
    ),
    redactedInBrowser: attachment ? attachment.redactedInBrowser : false,
  });

  return { ok: true, response };
}
