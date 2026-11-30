import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  dispatchRedactedExtraction,
  evaluateFileRedactionGate,
  FILE_REDACTION_BLOCK_MESSAGE,
  REDACTED_IMAGE_REVIEW_REMINDER,
} from '@/lib/browser-redactor';

describe('Q3 — Khóa gửi ảnh gốc lên AI khi chưa che thông tin cá nhân', () => {
  it('đánh giá đúng 5 trạng thái bật/tắt nút Phân tích bằng AI', () => {
    // 1. Chưa che (mới tải ảnh)
    const unredacted = evaluateFileRedactionGate({
      hasFile: true,
      hasText: false,
      boxCount: 0,
      hasFlattenedImage: false,
      isFlattenedStale: false,
      declaredNoPii: false,
    });
    expect(unredacted.canAnalyze).toBe(false);
    expect(unredacted.canConfirmRedactedCheckbox).toBe(false);
    expect(unredacted.canToggleNoPiiCheckbox).toBe(true);
    expect(unredacted.reason).toBe('missing_redaction');
    expect(unredacted.errorMessage).toBe(FILE_REDACTION_BLOCK_MESSAGE);

    // 2. Có vùng che nhưng chưa tạo ảnh phẳng
    const boxesNotFlattened = evaluateFileRedactionGate({
      hasFile: true,
      hasText: false,
      boxCount: 1,
      hasFlattenedImage: false,
      isFlattenedStale: false,
      declaredNoPii: false,
    });
    expect(boxesNotFlattened.canAnalyze).toBe(false);
    expect(boxesNotFlattened.canConfirmRedactedCheckbox).toBe(false);
    expect(boxesNotFlattened.canToggleNoPiiCheckbox).toBe(false);
    expect(boxesNotFlattened.reason).toBe('boxes_not_flattened');

    // 3. Ảnh phẳng cũ (vùng che thay đổi sau lần tạo cuối)
    const stale = evaluateFileRedactionGate({
      hasFile: true,
      hasText: false,
      boxCount: 2,
      hasFlattenedImage: true,
      isFlattenedStale: true,
      declaredNoPii: false,
    });
    expect(stale.canAnalyze).toBe(false);
    expect(stale.hasFreshRedactedImage).toBe(false);
    expect(stale.canConfirmRedactedCheckbox).toBe(false);
    expect(stale.reason).toBe('flattened_stale');
    expect(stale.errorMessage).toBe(FILE_REDACTION_BLOCK_MESSAGE);

    // 4. Ảnh phẳng mới (>= 1 vùng che, đã cập nhật)
    const fresh = evaluateFileRedactionGate({
      hasFile: true,
      hasText: false,
      boxCount: 2,
      hasFlattenedImage: true,
      isFlattenedStale: false,
      declaredNoPii: false,
    });
    expect(fresh.canAnalyze).toBe(true);
    expect(fresh.hasFreshRedactedImage).toBe(true);
    expect(fresh.canConfirmRedactedCheckbox).toBe(true);
    expect(fresh.canToggleNoPiiCheckbox).toBe(false);
    expect(fresh.reason).toBe('ok');
    expect(fresh.errorMessage).toBeNull();

    // 5. Chọn riêng "Tài liệu này không có thông tin cá nhân" khi chưa có vùng che nào
    const noPii = evaluateFileRedactionGate({
      hasFile: true,
      hasText: false,
      boxCount: 0,
      hasFlattenedImage: false,
      isFlattenedStale: false,
      declaredNoPii: true,
    });
    expect(noPii.canAnalyze).toBe(true);
    expect(noPii.hasValidNoPiiDeclaration).toBe(true);
    expect(noPii.canToggleNoPiiCheckbox).toBe(true);
    expect(noPii.reason).toBe('ok');

    // Nếu đã chọn không có TT cá nhân nhưng sau đó kéo vùng che -> phải tắt cho tới khi tạo ảnh phẳng
    const noPiiWithBox = evaluateFileRedactionGate({
      hasFile: true,
      hasText: false,
      boxCount: 1,
      hasFlattenedImage: false,
      isFlattenedStale: false,
      declaredNoPii: true,
    });
    expect(noPiiWithBox.canAnalyze).toBe(false);
    expect(noPiiWithBox.hasValidNoPiiDeclaration).toBe(false);
  });

  it('lớp chặn hàm gửi dispatchRedactedExtraction không bao giờ gọi AI khi thiếu ảnh phẳng, ảnh cũ hoặc 0 vùng chưa xác nhận không PII', async () => {
    let calls = 0;
    const fakeSend = async () => {
      calls += 1;
      return { ok: true };
    };

    // Có file nhưng chưa có ảnh phẳng
    const missingFlat = await dispatchRedactedExtraction({
      rawText: 'Báo giá',
      docType: 'supplier_quote',
      hasFile: true,
      attachment: null,
      filePiiRedactedConfirmed: true,
      sendRequest: fakeSend,
    });
    expect(missingFlat.ok).toBe(false);
    if (!missingFlat.ok) expect(missingFlat.error).toBe(FILE_REDACTION_BLOCK_MESSAGE);

    // Ảnh phẳng đã cũ do kéo thêm vùng
    const staleAttempt = await dispatchRedactedExtraction({
      rawText: '',
      docType: 'supplier_quote',
      hasFile: true,
      isFlattenedStale: true,
      attachment: {
        mimeType: 'image/png',
        base64: 'OLD_FLAT',
        redactedInBrowser: true,
        redactionBoxCount: 1,
      },
      filePiiRedactedConfirmed: true,
      sendRequest: fakeSend,
    });
    expect(staleAttempt.ok).toBe(false);
    if (!staleAttempt.ok) expect(staleAttempt.error).toBe(FILE_REDACTION_BLOCK_MESSAGE);

    // Ảnh phẳng 0 vùng che mà chưa xác nhận không có PII
    const zeroBoxAttempt = await dispatchRedactedExtraction({
      rawText: '',
      docType: 'supplier_quote',
      hasFile: true,
      declaredNoPii: false,
      attachment: {
        mimeType: 'image/png',
        base64: 'ZERO_BOX_FLAT',
        redactedInBrowser: true,
        redactionBoxCount: 0,
      },
      filePiiRedactedConfirmed: true,
      sendRequest: fakeSend,
    });
    expect(zeroBoxAttempt.ok).toBe(false);
    if (!zeroBoxAttempt.ok) expect(zeroBoxAttempt.error).toBe(FILE_REDACTION_BLOCK_MESSAGE);
    expect(calls).toBe(0);

    // Xác nhận tài liệu không có thông tin cá nhân (0 vùng, ảnh PNG phẳng) -> cho phép
    const noPiiAllowed = await dispatchRedactedExtraction({
      rawText: '',
      docType: 'supplier_quote',
      hasFile: true,
      declaredNoPii: true,
      attachment: {
        mimeType: 'image/png',
        base64: 'CLEAN_PNG_FLAT',
        redactedInBrowser: true,
        redactionBoxCount: 0,
      },
      filePiiRedactedConfirmed: false,
      sendRequest: fakeSend,
    });
    expect(noPiiAllowed.ok).toBe(true);
    expect(calls).toBe(1);
  });

  it('DocumentRedactor và QuoteExtractionDrawer nối đủ nhãn nhắc kiểm tra lại, cập nhật ảnh cũ và checkbox riêng không có TT cá nhân', () => {
    const root = process.cwd();
    const redactorSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'redaction', 'DocumentRedactor.tsx'),
      'utf8'
    );
    const drawerSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );

    expect(redactorSrc).toContain('Cập nhật lại bản ảnh đã che');
    expect(redactorSrc).toContain('REDACTED_IMAGE_REVIEW_REMINDER');
    expect(REDACTED_IMAGE_REVIEW_REMINDER).toBe(
      'Kiểm tra lại: ảnh còn thấy SĐT, số tài khoản, tên người không?'
    );
    expect(drawerSrc).toContain('Tài liệu này không có thông tin cá nhân');
    expect(drawerSrc).toContain('Tôi đã che thông tin cá nhân');
    expect(drawerSrc).toContain('evaluateFileRedactionGate');
    expect(drawerSrc).toContain('FILE_REDACTION_BLOCK_MESSAGE');
  });
});
