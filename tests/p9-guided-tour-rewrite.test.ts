import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findTourTargetElement,
  hasBlockingOverlayInDom,
  TOUR_STEPS_BY_SCREEN,
  type TourScreenKey,
} from '@/lib/tour-steps';

const root = process.cwd();

function readFile(rel: string): string {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

describe('P9 — Viết lại Guided Tour theo nhiệm vụ & tự tạm dừng khi mở modal/drawer/popover', () => {
  it('đủ đúng số bước theo Mục 5 ở cả 5 màn hình và mỗi bước đủ 3 phần: Việc bạn làm, Nhập gì, Kết quả nghĩa là gì', () => {
    const expectedCounts: Record<TourScreenKey, number> = {
      dashboard: 3,
      'cong-viec': 4,
      'batch-detail': 6,
      'quyet-toan': 3,
      settings: 3,
    };

    for (const [screen, count] of Object.entries(expectedCounts) as Array<[TourScreenKey, number]>) {
      const steps = TOUR_STEPS_BY_SCREEN[screen];
      expect(steps).toHaveLength(count);
      for (const step of steps) {
        expect(step.title.trim().length).toBeGreaterThan(0);
        expect(step.whatYouDo.trim().length).toBeGreaterThan(0);
        expect(step.whatToEnter.trim().length).toBeGreaterThan(0);
        expect(step.resultMeaning.trim().length).toBeGreaterThan(0);
        expect(step.targetSelector).toContain('data-tour=');
      }
    }
  });

  it('không còn nhắc tới chế độ giao diện, Chuyên sâu, Xếp hạng, Gom nhiều xưởng trong toàn bộ nội dung tour', () => {
    const allText = Object.values(TOUR_STEPS_BY_SCREEN)
      .flat()
      .flatMap((s) => [s.title, s.whatYouDo, s.whatToEnter, s.resultMeaning, s.description, s.targetHint])
      .join(' ')
      .toLowerCase();

    expect(allText).not.toContain('chế độ giao diện');
    expect(allText).not.toContain('chuyên sâu');
    expect(allText).not.toContain('xếp hạng');
    expect(allText).not.toContain('gom nhiều xưởng');
  });

  it('phát hiện modal/ngăn kéo/popover đang mở (hasBlockingOverlayInDom) và bỏ qua chính GuidedTour', () => {
    const makeFakeEl = (attrs: Record<string, string | null>, insideTour = false) => ({
      getAttribute: (name: string) => attrs[name] ?? null,
      closest: (sel: string) => (insideTour && sel === '[data-guided-tour-root="true"]' ? {} : null),
    });

    const docWithModal = {
      querySelectorAll: () => [makeFakeEl({ role: 'dialog', 'aria-modal': 'true' })],
    } as unknown as Document;
    expect(hasBlockingOverlayInDom(docWithModal)).toBe(true);

    const docWithTourOnly = {
      querySelectorAll: () => [makeFakeEl({ role: 'dialog', 'aria-modal': 'true' }, true)],
    } as unknown as Document;
    expect(hasBlockingOverlayInDom(docWithTourOnly)).toBe(false);

    const docClosed = {
      querySelectorAll: () => [],
    } as unknown as Document;
    expect(hasBlockingOverlayInDom(docClosed)).toBe(false);
  });

  it('findTourTargetElement ưu tiên targetSelector và tự lùi về fallbackSelectors khi phần tử chính không hiển thị', () => {
    const fallbackEl = {
      getBoundingClientRect: () => ({ width: 120, height: 40, top: 10, left: 10 }),
    } as unknown as HTMLElement;

    const fakeDoc = {
      querySelector: (sel: string) => (sel === '[data-tour="db-open-batch"]' ? fallbackEl : null),
    } as unknown as Document;

    const found = findTourTargetElement(
      {
        targetSelector: '[data-tour="db-starter-btn"]',
        fallbackSelectors: ['[data-tour="db-open-batch"]'],
      },
      fakeDoc
    );
    expect(found).toBe(fallbackEl);
  });

  it('gắn đủ data-tour trên các phần tử mới/hiện có và tự tạm dừng tour khi modal/drawer/popover mở', () => {
    const tourComp = readFile('src/components/tour/GuidedTour.tsx');
    const appShell = readFile('src/components/layout/AppShell.tsx');
    const dashboardPage = readFile('src/app/(workspace)/dashboard/page.tsx');
    const dashProgress = readFile('src/components/dashboard/DashboardBatchProgress.tsx');
    const dashHeader = readFile('src/components/dashboard/DashboardHeader.tsx');
    const dashKpis = readFile('src/components/dashboard/DashboardKpiStrip.tsx');
    const congViecPage = readFile('src/app/(workspace)/cong-viec/page.tsx');
    const batchPage = readFile('src/app/(workspace)/batches/[id]/page.tsx');
    const verdictCard = readFile('src/components/batches/BatchVerdictCard.tsx');
    const quyetToanPage = readFile('src/app/(workspace)/quyet-toan/page.tsx');
    const settingsPage = readFile('src/app/(workspace)/settings/page.tsx');
    const drawer = readFile('src/components/quotes/QuoteExtractionDrawer.tsx');

    // GuidedTour hiển thị đủ 3 phần + cơ chế tạm dừng + nút Bỏ qua + lưu tour_progress
    expect(tourComp).toContain('Việc bạn làm:');
    expect(tourComp).toContain('Nhập gì:');
    expect(tourComp).toContain('Kết quả nghĩa là gì:');
    expect(tourComp).toContain('hasBlockingOverlayInDom');
    expect(tourComp).toContain('overlayPaused');
    expect(tourComp).toContain('Bỏ qua');
    expect(tourComp).toContain('tour_progress');

    // AppShell tạm dừng tour khi mở drawer / onboarding / popover
    expect(appShell).toContain('drawer.open');
    expect(appShell).toContain('Boolean(onboardingUser)');
    expect(appShell).toContain('paused={');

    // Phần tử mới theo yêu cầu P9: BatchVerdictCard, nút Dùng dữ liệu mẫu, chip nhận diện loại tài liệu
    expect(verdictCard).toContain('data-tour="bd-verdict"');
    expect(dashboardPage).toContain('data-tour="db-starter-btn"');
    expect(dashProgress).toContain('data-tour="db-starter-btn"');
    expect(drawer).toContain('data-tour="quote-doctype-chip"');

    // Toàn bộ targetSelector trên 5 màn đều khớp DOM thực tế
    const corpus = [
      dashboardPage,
      dashProgress,
      dashHeader,
      dashKpis,
      congViecPage,
      batchPage,
      verdictCard,
      quyetToanPage,
      settingsPage,
    ].join('\n');

    for (const step of Object.values(TOUR_STEPS_BY_SCREEN).flat()) {
      const m = step.targetSelector.match(/data-tour="([^"]+)"/);
      expect(m?.[1]).toBeTruthy();
      const attrVal = m![1];
      expect(
        corpus.includes(`data-tour="${attrVal}"`) || corpus.includes(`'${attrVal}'`)
      ).toBe(true);
    }

    // Settings giữ nút Xem lại hướng dẫn
    expect(settingsPage).toContain('Xem lại hướng dẫn');
  });
});
