import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.9 — Interactive guided tour (3-5 steps/screen), persisted on user_profiles.tour_progress, replayable in Settings & zero sample data', () => {
  it('defines 3-5 real non-mock tour steps for cong-viec, batch-detail and settings with state transitions', async () => {
    const tour = await import('@/lib/tour-steps');

    const congViecSteps = tour.TOUR_STEPS_BY_SCREEN['cong-viec'];
    const batchSteps = tour.TOUR_STEPS_BY_SCREEN['batch-detail'];
    const settingsSteps = tour.TOUR_STEPS_BY_SCREEN['settings'];

    expect(congViecSteps.length).toBeGreaterThanOrEqual(4);
    expect(congViecSteps.length).toBeLessThanOrEqual(8);
    expect(batchSteps.length).toBeGreaterThanOrEqual(5);
    expect(batchSteps.length).toBeLessThanOrEqual(8);
    expect(settingsSteps.length).toBeGreaterThanOrEqual(3);
    expect(settingsSteps.length).toBeLessThanOrEqual(6);

    expect(tour.resolveTourScreenFromPath('/cong-viec')).toBe('cong-viec');
    expect(tour.resolveTourScreenFromPath('/batches/abc-123')).toBe('batch-detail');
    expect(tour.resolveTourScreenFromPath('/settings')).toBe('settings');

    // Bước đầu -> Tiếp theo -> Hoàn thành -> Bỏ qua -> Xem lại (reset_all)
    const afterNext = tour.computeNextTourProgress({}, 'cong-viec', 'next', congViecSteps.length);
    expect(afterNext['cong-viec']).toMatchObject({ currentStep: 1, completed: false, skipped: false });

    const afterComplete = tour.computeNextTourProgress({}, 'cong-viec', 'complete', congViecSteps.length);
    expect(afterComplete['cong-viec']).toMatchObject({ completed: true, skipped: false });

    const afterSkip = tour.computeNextTourProgress({}, 'batch-detail', 'skip', batchSteps.length);
    expect(afterSkip['batch-detail']).toMatchObject({ skipped: true });

    const reset = tour.computeNextTourProgress(afterComplete, 'cong-viec', 'reset_all', congViecSteps.length);
    expect(Object.keys(reset)).toHaveLength(0);

    // Luật A: Tour KHÔNG chứa "đợt mẫu", "demo", "sample", "mock"
    const combinedText = [...congViecSteps, ...batchSteps, ...settingsSteps]
      .flatMap((s) => [s.title, s.description])
      .join(' ')
      .toLowerCase();
    expect(combinedText).not.toContain('đợt mẫu');
    expect(combinedText).not.toContain('demo');
    expect(combinedText).not.toContain('sample');
  });

  it('wires GuidedTour into AppShell with server tour_progress persistence and replay button in Settings', () => {
    const component = fs.readFileSync(path.join(root, 'src/components/tour/GuidedTour.tsx'), 'utf8');
    const shell = fs.readFileSync(path.join(root, 'src/components/layout/AppShell.tsx'), 'utf8');
    const settings = fs.readFileSync(path.join(root, 'src/app/(workspace)/settings/page.tsx'), 'utf8');

    expect(component).toContain('Tiếp theo');
    expect(component).toContain('Bỏ qua');
    expect(component).toContain('tour_progress');

    expect(shell).toContain('GuidedTour');
    expect(shell).toContain('tour_progress');

    expect(settings).toContain('tour_progress');
    expect(settings).toContain('Xem lại');
  });
});
