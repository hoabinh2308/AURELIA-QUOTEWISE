import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.1 — In-browser image & multi-page PDF PII redaction, env page limit, sensitive doc unlock & storage ownership', () => {
  it('reads NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES strictly from env with zero hardcoded default', async () => {
    const cfgMod = await import('@/lib/redaction-config');

    expect(cfgMod.getPdfRedactionConfig({}).pdfEnabled).toBe(false);
    expect(cfgMod.getPdfRedactionConfig({}).maxPages).toBeNull();
    expect(cfgMod.getPdfRedactionConfig({ NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES: '' }).pdfEnabled).toBe(false);
    expect(cfgMod.getPdfRedactionConfig({ NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES: '0' }).pdfEnabled).toBe(false);
    expect(cfgMod.getPdfRedactionConfig({ NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES: '-3' }).pdfEnabled).toBe(false);

    const enabled = cfgMod.getPdfRedactionConfig({ NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES: '4' });
    expect(enabled.pdfEnabled).toBe(true);
    expect(enabled.maxPages).toBe(4);

    // Enforces configured limit on multi-page PDFs
    const overLimit = cfgMod.validatePdfPageLimit(5, enabled);
    expect(overLimit.allowed).toBe(false);
    expect(overLimit.error).toContain('4');

    const withinLimit = cfgMod.validatePdfPageLimit(3, enabled);
    expect(withinLimit.allowed).toBe(true);

    const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(envExample).toContain('NEXT_PUBLIC_PDF_REDACTION_MAX_PAGES=');
  });

  it('guarantees raw unredacted files/PDFs NEVER leave browser to server or AI (verified via network blocker)', async () => {
    const redactor = await import('@/lib/browser-redactor');

    let networkCalls = 0;
    const blockedNetworkDispatch = async () => {
      networkCalls += 1;
      throw new Error('Network call attempted with unredacted data!');
    };

    // 1. Raw PDF -> chặn trước khi chạm mạng
    const pdfAttempt = await redactor.dispatchRedactedExtraction({
      rawText: '',
      docType: 'freight_rate',
      attachment: {
        mimeType: 'application/pdf',
        base64: 'JVBERi0xLjQK...',
        redactedInBrowser: false,
      },
      filePiiRedactedConfirmed: true,
      sendRequest: blockedNetworkDispatch,
    });
    expect(pdfAttempt.ok).toBe(false);
    expect(networkCalls).toBe(0);

    // 2. Hóa đơn / hợp đồng / ảnh đơn chưa qua bước che trình duyệt -> chặn trước khi chạm mạng
    for (const sensitiveDoc of ['invoice', 'contract', 'order_screenshot'] as const) {
      const unredactedAttempt = await redactor.dispatchRedactedExtraction({
        rawText: '',
        docType: sensitiveDoc,
        attachment: {
          mimeType: 'image/png',
          base64: 'RAW_UNREDACTED_IMAGE',
          redactedInBrowser: false,
        },
        filePiiRedactedConfirmed: true,
        sendRequest: blockedNetworkDispatch,
      });
      expect(unredactedAttempt.ok).toBe(false);
      expect(networkCalls).toBe(0);
    }

    // 3. Bản ảnh đã được vẽ che trên trình duyệt (redactedInBrowser: true) mới được phép gửi
    let capturedBody: Record<string, unknown> | undefined;
    const okResult = await redactor.dispatchRedactedExtraction({
      rawText: '',
      docType: 'invoice',
      attachment: {
        mimeType: 'image/png',
        base64: 'REDACTED_FLAT_PNG_BASE64',
        redactedInBrowser: true,
        redactionBoxCount: 2,
      },
      filePiiRedactedConfirmed: true,
      sendRequest: async (payload) => {
        networkCalls += 1;
        capturedBody = payload;
        return { ok: true, data: {} };
      },
    });
    expect(okResult.ok).toBe(true);
    expect(networkCalls).toBe(1);
    expect(capturedBody?.fileBase64).toBe('REDACTED_FLAT_PNG_BASE64');
    expect(capturedBody?.redactedInBrowser).toBe(true);
  });

  it('normalizes drag-draw redaction boxes cleanly and flattens pixel blocks onto canvas output', async () => {
    const redactor = await import('@/lib/browser-redactor');

    const rect = redactor.normalizeRedactionRect({
      startX: 180,
      startY: 120,
      endX: 60,
      endY: 40,
      canvasWidth: 400,
      canvasHeight: 200,
      pageIndex: 0,
      label: 'bank_account',
    });

    expect(rect.xPct).toBeCloseTo(0.15, 6);
    expect(rect.yPct).toBeCloseTo(0.2, 6);
    expect(rect.wPct).toBeCloseTo(0.3, 6);
    expect(rect.hPct).toBeCloseTo(0.4, 6);
    expect(rect.label).toBe('bank_account');

    // Kiểm tra hàm áp dụng khung che lên mock 2D canvas context
    const drawnFillRects: Array<[number, number, number, number]> = [];
    const mockCtx = {
      fillStyle: '',
      font: '',
      fillRect(x: number, y: number, w: number, h: number) {
        drawnFillRects.push([x, y, w, h]);
      },
      fillText() {},
    };
    redactor.drawRedactionBoxesOnContext(mockCtx as never, [rect], 400, 200);
    expect(drawnFillRects.length).toBeGreaterThanOrEqual(1);
    expect(drawnFillRects[0]).toEqual([60, 40, 120, 80]);
  });

  it('enforces shop-level storage path ownership and file deletion on request, plus route redaction gate', async () => {
    const actions = await import('@/lib/procurement-actions');

    expect(actions.assertStoragePathOwnedByShop('shop-1', 'shop-1/abc.png')).toBe(true);
    expect(actions.assertStoragePathOwnedByShop('shop-1', 'shop-2/abc.png')).toBe(false);
    expect(actions.assertStoragePathOwnedByShop('shop-1', 'shop-1/../shop-2/abc.png')).toBe(false);

    const removedPaths: string[] = [];
    const fakeSupabase = {
      storage: {
        from() {
          return {
            async remove(paths: string[]) {
              removedPaths.push(...paths);
              return { data: [], error: null };
            },
          };
        },
      },
      from() {
        return {
          update() {
            return { async eq() { return { data: null, error: null }; } };
          },
          delete() {
            return { async eq() { return { data: null, error: null }; } };
          },
        };
      },
    };

    const denied = await actions.deleteOwnedStorageFile(
      fakeSupabase as never,
      'shop-1',
      'shop-2/secret.png'
    );
    expect(denied.error).not.toBeNull();
    expect(removedPaths).toEqual([]);

    const allowed = await actions.deleteOwnedStorageFile(
      fakeSupabase as never,
      'shop-1',
      'shop-1/redacted-invoice.png'
    );
    expect(allowed.error).toBeNull();
    expect(removedPaths).toEqual(['shop-1/redacted-invoice.png']);

    const routeSrc = fs.readFileSync(
      path.join(root, 'src', 'app', 'api', 'extract-quote', 'route.ts'),
      'utf8'
    );
    expect(routeSrc).toContain('redactedInBrowser');
    expect(routeSrc).toContain('application/pdf');
  });
});
