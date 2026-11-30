import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('Phase 1A.9 — Landing (no prefilled numbers, 3 real scenarios), EmptyStateCard, progressive mode hints & updated 5-step guide', () => {
  it('updates LandingPage H1 with "hôm nay phải chuyển bao nhiêu", keeps Quick Look empty, and presents 3 real scenarios without fabricated numbers', () => {
    const landing = read('src/components/marketing/LandingPage.tsx');

    expect(landing).toContain('Biết giá vốn thật');
    expect(landing).toContain('trước khi đặt cọc');
    expect(landing).toContain('hôm nay phải chuyển bao nhiêu');
    expect(landing).toContain('Tự nhập số thật của bạn');

    // Ba tình huống thật (so cọc, trần giá vốn / lãi một đơn, đối chiếu nguồn cam kết) dùng công thức chữ
    expect(landing).toContain('Phải chuyển hôm nay =');
    expect(landing).toContain('Trần giá vốn =');
    expect(landing).toContain('nguồn gốc');

    // Không có số điền sẵn trong state ban đầu của Landing
    expect(landing).toContain("useState('')");
  });

  it('implements progressive mode hint logic (Thử / Để sau / Đừng hỏi nữa) without auto-switching', async () => {
    const hints = await import('@/lib/ui-mode-hints');

    // Chế độ Đầy đủ không gợi ý nâng cấp nữa
    expect(
      hints.shouldSuggestFullMode({
        uiMode: 'full',
        batchCount: 5,
        maxQuotesInAnyBatch: 4,
        hasForeignCurrencyQuote: true,
        clickedAdvancedToggle: true,
        dismissedHints: [],
      })
    ).toBe(false);

    // Người dùng mới chưa chạm điều kiện -> chưa gợi ý
    expect(
      hints.shouldSuggestFullMode({
        uiMode: 'basic',
        batchCount: 1,
        maxQuotesInAnyBatch: 1,
        hasForeignCurrencyQuote: false,
        clickedAdvancedToggle: false,
        dismissedHints: [],
      })
    ).toBe(false);

    // Hoàn thành/có >= 3 đợt HOẶC nhiều báo giá trong 1 đợt HOẶC ngoại tệ HOẶC bấm nâng cao -> gợi ý
    expect(
      hints.shouldSuggestFullMode({
        uiMode: 'basic',
        batchCount: 3,
        maxQuotesInAnyBatch: 1,
        hasForeignCurrencyQuote: false,
        clickedAdvancedToggle: false,
        dismissedHints: [],
      })
    ).toBe(true);

    expect(
      hints.shouldSuggestFullMode({
        uiMode: 'basic',
        batchCount: 1,
        maxQuotesInAnyBatch: 2,
        hasForeignCurrencyQuote: false,
        clickedAdvancedToggle: false,
        dismissedHints: [],
      })
    ).toBe(true);

    expect(
      hints.shouldSuggestFullMode({
        uiMode: 'basic',
        batchCount: 0,
        maxQuotesInAnyBatch: 0,
        hasForeignCurrencyQuote: true,
        clickedAdvancedToggle: false,
        dismissedHints: [],
      })
    ).toBe(true);

    // Nếu người dùng đã bấm "Đừng hỏi nữa" -> không hiện lại
    expect(
      hints.shouldSuggestFullMode({
        uiMode: 'basic',
        batchCount: 5,
        maxQuotesInAnyBatch: 4,
        hasForeignCurrencyQuote: true,
        clickedAdvancedToggle: true,
        dismissedHints: ['suggest_full_mode'],
      })
    ).toBe(false);
  });

  it('provides EmptyStateCard with "Dán báo giá thật của bạn", progressive banner actions, mode switcher & rewritten 5 guide steps', () => {
    const emptyCard = read('src/components/ui/EmptyStateCard.tsx');
    expect(emptyCard).toContain('Dán báo giá thật của bạn');

    const workPage = read('src/app/(workspace)/cong-viec/page.tsx');
    expect(workPage).toContain('EmptyStateCard');
    expect(workPage).toContain('Thử');
    expect(workPage).toContain('Để sau');
    expect(workPage).toContain('Đừng hỏi nữa');

    const settingsPage = read('src/app/(workspace)/settings/page.tsx');
    expect(settingsPage).toContain('phải chuyển hôm nay');
    expect(settingsPage).toContain('Chế độ giao diện');
    expect(settingsPage).toContain('cơ bản');
    expect(settingsPage).toContain('đầy đủ');
    expect(settingsPage).toContain('cân quy đổi');
  });

  it('provides standalone golden-dataset eval harness outside src/ and build', () => {
    expect(fs.existsSync(path.join(root, 'evals', 'README.md'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'evals', 'run-golden-eval.mjs'))).toBe(true);
  });
});
