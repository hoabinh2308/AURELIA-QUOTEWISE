import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildExtractionInputSignature,
  extractDocTypeFromApiResponse,
  getDocTypeShortLabel,
  parseBatchIdFromPathname,
  resolveDefaultBatchId,
  resolveDocTypeForExtraction,
} from '@/lib/quote-drawer-defaults';

const root = process.cwd();

describe('P7 — QuoteExtractionDrawer Bước 1: Tự nhận diện loại tài liệu & mặc định đích lưu', () => {
  it('chọn đích lưu mặc định: đợt đang mở > đợt Đang thu thập gần nhất > Hộp chờ', () => {
    const batches = [
      { id: 'b-selected', status: 'selected' as const, updated_at: '2026-11-29T12:00:00Z' },
      { id: 'b-open-old', status: 'open' as const, updated_at: '2026-11-27T08:00:00Z' },
      { id: 'b-open-new', status: 'open' as const, updated_at: '2026-11-28T15:30:00Z' },
      { id: 'b-archived', status: 'archived' as const, updated_at: '2026-11-29T13:00:00Z' },
    ];

    expect(
      resolveDefaultBatchId({
        defaultBatchId: 'b-current',
        batches,
      })
    ).toBe('b-current');

    expect(
      resolveDefaultBatchId({
        defaultBatchId: null,
        batches,
      })
    ).toBe('b-open-new');

    expect(
      resolveDefaultBatchId({
        defaultBatchId: null,
        batches: [batches[0], batches[3]],
      })
    ).toBe('');

    expect(
      resolveDefaultBatchId({
        defaultBatchId: null,
        batches: [],
      })
    ).toBe('');

    expect(
      resolveDefaultBatchId({
        isEditingQuote: true,
        existingQuoteBatchId: null,
        defaultBatchId: 'b-current',
        batches,
      })
    ).toBe('');
  });

  it('trích xuất đúng batchId từ đường dẫn /batches/[id] và bỏ qua /batches/new hay trang khác', () => {
    expect(parseBatchIdFromPathname('/batches/batch-123')).toBe('batch-123');
    expect(parseBatchIdFromPathname('/batches/batch-123?tab=compare')).toBe('batch-123');
    expect(parseBatchIdFromPathname('/batches/new')).toBeNull();
    expect(parseBatchIdFromPathname('/cong-viec')).toBeNull();
    expect(parseBatchIdFromPathname('/hop-cho')).toBeNull();
    expect(parseBatchIdFromPathname(null)).toBeNull();
  });

  it('chế độ Tự nhận diện gọi classifyOnly 1 lần, dùng lại kết quả cùng dữ liệu và fallback Báo giá hàng hóa khi lỗi', async () => {
    const sig = buildExtractionInputSignature('Xưởng A báo giá 45k/cái MOQ 100', null);
    const classifySpy = vi.fn().mockResolvedValue('freight_rate');

    const first = await resolveDocTypeForExtraction({
      selection: 'auto',
      cachedSignature: null,
      currentSignature: sig,
      cachedDetectedDocType: null,
      runClassifyOnly: classifySpy,
    });
    expect(first).toEqual({
      docType: 'freight_rate',
      ranClassify: true,
      fellBackToDefault: false,
    });
    expect(classifySpy).toHaveBeenCalledTimes(1);

    // Gọi lại với cùng nội dung -> dùng lại, không gọi AI 2 lần
    const second = await resolveDocTypeForExtraction({
      selection: 'auto',
      cachedSignature: sig,
      currentSignature: sig,
      cachedDetectedDocType: first.docType,
      runClassifyOnly: classifySpy,
    });
    expect(second).toEqual({
      docType: 'freight_rate',
      ranClassify: false,
      fellBackToDefault: false,
    });
    expect(classifySpy).toHaveBeenCalledTimes(1);

    // Khi classifyOnly lỗi -> fallback mặc định 'supplier_quote' (Báo giá hàng hóa)
    const failingSpy = vi.fn().mockRejectedValue(new Error('network error'));
    const fallback = await resolveDocTypeForExtraction({
      selection: 'auto',
      cachedSignature: null,
      currentSignature: sig,
      cachedDetectedDocType: null,
      runClassifyOnly: failingSpy,
    });
    expect(fallback).toEqual({
      docType: 'supplier_quote',
      ranClassify: true,
      fellBackToDefault: true,
    });
    expect(getDocTypeShortLabel(fallback.docType)).toBe('Báo giá hàng hóa');

    // Khi người dùng đã chọn tay -> không gọi classifyOnly
    const manualSpy = vi.fn();
    const manual = await resolveDocTypeForExtraction({
      selection: 'invoice',
      cachedSignature: null,
      currentSignature: sig,
      cachedDetectedDocType: null,
      runClassifyOnly: manualSpy,
    });
    expect(manual).toEqual({
      docType: 'invoice',
      ranClassify: false,
      fellBackToDefault: false,
    });
    expect(manualSpy).not.toHaveBeenCalled();
  });

  it('dùng lại loại tài liệu nếu /api/extract-quote trả về cùng lượt', () => {
    expect(extractDocTypeFromApiResponse({ classification: { doc_type: 'invoice' } })).toBe('invoice');
    expect(extractDocTypeFromApiResponse({ docType: 'order_screenshot' })).toBe('order_screenshot');
    expect(extractDocTypeFromApiResponse({ docType: 'invalid_type' })).toBeNull();
  });

  it('QuoteExtractionDrawer và AppShell hiển thị gọn 1 dòng đích lưu, chip Tự nhận diện/Đã nhận diện và giữ nguyên khiên PII', () => {
    const drawerSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );
    const appShellSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'layout', 'AppShell.tsx'),
      'utf8'
    );

    expect(drawerSrc).toContain('Tự nhận diện');
    expect(drawerSrc).toContain('Đã nhận diện:');
    expect(drawerSrc).toContain('Đổi loại');
    expect(drawerSrc).toContain('Sẽ lưu vào:');
    expect(drawerSrc).toContain('showBatchPicker');
    expect(drawerSrc).toContain('showDocTypePicker');
    expect(drawerSrc).not.toContain('Nhờ AI tự nhận diện loại tài liệu');

    // Giữ nguyên khiên PII văn bản & bước che ảnh/PDF
    expect(drawerSrc).toContain('sanitizePIIBeforeAI');
    expect(drawerSrc).toContain('DocumentRedactor');
    expect(drawerSrc).toContain('Tôi đã che thông tin cá nhân');
    expect(drawerSrc).toContain('validateExtractionInputConsent');
    expect(drawerSrc).toContain('dispatchRedactedExtraction');

    // AppShell tự lấy đợt đang mở từ đường dẫn /batches/[id]
    expect(appShellSrc).toContain('parseBatchIdFromPathname(pathname)');
  });
});
