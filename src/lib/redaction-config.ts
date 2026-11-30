export type PdfRedactionConfig =
  | {
      pdfEnabled: true;
      maxPages: number;
      reasonCode: null;
      userMessage: null;
    }
  | {
      pdfEnabled: false;
      maxPages: null;
      reasonCode: 'missing_pdf_page_limit_config';
      userMessage: string;
    };

/**
 * Đọc giới hạn số trang PDF tối đa từ biến môi trường (Phụ lục C mục 1B.1).
 * TUYỆT ĐỐI KHÔNG đặt số mặc định trong mã nguồn; thiếu cấu hình thì tắt nạp PDF kèm thông báo.
 */
export function getPdfRedactionConfig(
  env: Record<string, string | undefined>
): PdfRedactionConfig {
  const raw = (env.NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES ?? '').trim();
  if (!raw) {
    return {
      pdfEnabled: false,
      maxPages: null,
      reasonCode: 'missing_pdf_page_limit_config',
      userMessage:
        'Chức năng nạp PDF nhiều trang đang tắt do chưa cấu hình NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES. Bạn hãy tải ảnh đã chụp từng trang để che trên trình duyệt hoặc nhập tay bên phải.',
    };
  }

  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return {
      pdfEnabled: false,
      maxPages: null,
      reasonCode: 'missing_pdf_page_limit_config',
      userMessage:
        'Cấu hình NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES không hợp lệ (cần số nguyên dương). Hãy dùng ảnh hoặc nhập tay bên phải.',
    };
  }

  return {
    pdfEnabled: true,
    maxPages: parsed,
    reasonCode: null,
    userMessage: null,
  };
}

export function validatePdfPageLimit(
  numPages: number,
  config: PdfRedactionConfig
): { allowed: boolean; error: string | null } {
  if (!config.pdfEnabled || config.maxPages === null) {
    return {
      allowed: false,
      error:
        config.userMessage ??
        'Chưa cấu hình giới hạn số trang PDF (NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES).',
    };
  }
  if (!Number.isInteger(numPages) || numPages <= 0) {
    return {
      allowed: false,
      error: 'Không đọc được số trang của tệp PDF này.',
    };
  }
  if (numPages > config.maxPages) {
    return {
      allowed: false,
      error: `Tệp PDF có ${numPages} trang, vượt giới hạn tối đa ${config.maxPages} trang mỗi lượt. Hãy tách nhỏ PDF hoặc chụp ảnh từng trang quan trọng.`,
    };
  }
  return { allowed: true, error: null };
}
