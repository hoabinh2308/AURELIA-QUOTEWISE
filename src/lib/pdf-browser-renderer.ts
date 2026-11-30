import {
  getPdfRedactionConfig,
  validatePdfPageLimit,
} from '@/lib/redaction-config';

export interface RenderedPdfPage {
  pageIndex: number;
  pageNumber: number;
  totalPages: number;
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Chuyển từng trang PDF thành ảnh ngay trong trình duyệt bằng Canvas (pdfjs-dist).
 * Tuyệt đối không gửi file PDF gốc lên máy chủ hoặc AI.
 */
export async function renderPdfFileToBrowserImages(
  file: File
): Promise<
  | { ok: true; pages: RenderedPdfPage[]; totalPages: number }
  | { ok: false; error: string }
> {
  const cfg = getPdfRedactionConfig({
    NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES: process.env.NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES,
  });

  if (!cfg.pdfEnabled || cfg.maxPages === null) {
    return {
      ok: false,
      error:
        cfg.userMessage ??
        'Chức năng nạp PDF nhiều trang đang tắt do chưa cấu hình NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES.',
    };
  }

  try {
    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/api/pdf-worker';

    const bytes = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjsLib.getDocument({ data: bytes });
    const pdfDoc = await loadingTask.promise;

    const limitCheck = validatePdfPageLimit(pdfDoc.numPages, cfg);
    if (!limitCheck.allowed) {
      return {
        ok: false,
        error: limitCheck.error ?? 'Số trang PDF vượt quá giới hạn cho phép.',
      };
    }

    const pages: RenderedPdfPage[] = [];
    for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext('2d');
      if (!context) {
        return {
          ok: false,
          error: 'Trình duyệt không khởi tạo được Canvas để chuyển trang PDF.',
        };
      }

      await page.render({ canvasContext: context, viewport }).promise;
      pages.push({
        pageIndex: pageNumber - 1,
        pageNumber,
        totalPages: pdfDoc.numPages,
        dataUrl: canvas.toDataURL('image/png'),
        width: canvas.width,
        height: canvas.height,
      });
    }

    return { ok: true, pages, totalPages: pdfDoc.numPages };
  } catch {
    return {
      ok: false,
      error: 'Không đọc được tệp PDF trên trình duyệt. Hãy thử chụp ảnh màn hình hoặc nhập tay.',
    };
  }
}
