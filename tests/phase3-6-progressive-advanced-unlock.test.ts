import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADVANCED_MODE_HINT_KEY,
  shouldSuggestAdvancedMode,
} from '../src/lib/ui-mode-hints';

describe('Phase 3.6 — Gợi ý mở Chế độ Chuyên sâu tuần tự (Thử / Để sau / Đừng hỏi nữa) và giữ giao diện gọn theo uiMode', () => {
  it('Chỉ gợi ý mở Chế độ Chuyên sâu khi đã đối chiếu chứng từ, có luồng sau chốt và không bị tắt vĩnh viễn', () => {
    expect(
      shouldSuggestAdvancedMode({
        currentMode: 'full',
        hasReconciledDocument: true,
        hasPostFinalizeActivity: true,
        multiBatchCount: 2,
        dismissedHints: [],
      })
    ).toBe(true);

    expect(
      shouldSuggestAdvancedMode({
        currentMode: 'full',
        hasReconciledDocument: true,
        hasPostFinalizeActivity: true,
        multiBatchCount: 2,
        dismissedHints: [ADVANCED_MODE_HINT_KEY],
      })
    ).toBe(false);
  });

  it('Trang /cong-viec gợi ý nâng lên Chuyên sâu theo Mục 7G và /batches/[id] có nút bật/ẩn công cụ Chuyên sâu khi chưa ở chế độ advanced', () => {
    const congViecSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(workspace)/cong-viec/page.tsx'),
      'utf8'
    );
    expect(congViecSrc).toContain('shouldSuggestAdvancedMode');
    expect(congViecSrc).toContain('tryAdvancedMode');
    expect(congViecSrc).toContain('ADVANCED_MODE_HINT_KEY');

    const batchPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(workspace)/batches/[id]/page.tsx'),
      'utf8'
    );
    expect(batchPageSrc).toContain('showAdvancedTools');
    expect(batchPageSrc).toContain("uiMode === 'advanced'");
  });
});
