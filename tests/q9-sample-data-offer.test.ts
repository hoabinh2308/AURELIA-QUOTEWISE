import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildSampleOfferMetadataUpdate,
  shouldShowSampleOffer,
} from '@/lib/sample-data-offer';
import { RECREATE_STARTER_DATA_BUTTON_LABEL } from '@/lib/starter-seed';
import { resolveTourStep, TOUR_STEPS_BY_SCREEN } from '@/lib/tour-steps';

describe('Q9 — Lời mời Dùng dữ liệu mẫu chỉ hiện ở lần đăng nhập đầu tiên', () => {
  it('shouldShowSampleOffer xử lý chính xác 5 kịch bản bắt buộc', () => {
    const sid1 = '2026-11-30T01:00:00.000Z';
    const sid2 = '2026-11-30T02:15:00.000Z';

    // 1. Chưa có metadata -> hiện
    expect(
      shouldShowSampleOffer({
        lastSignInAt: sid1,
        metadata: {},
        hasAnyBatch: false,
      })
    ).toBe(true);
    expect(
      shouldShowSampleOffer({
        lastSignInAt: sid1,
        metadata: null,
        hasAnyBatch: false,
      })
    ).toBe(true);

    // 2. Đã ghi session cùng sid (tải lại trang trong phiên đăng nhập đầu) -> vẫn hiện
    expect(
      shouldShowSampleOffer({
        lastSignInAt: sid1,
        metadata: { sample_offer_session: sid1 },
        hasAnyBatch: false,
      })
    ).toBe(true);

    // 3. Đăng xuất rồi đăng nhập lại (sid khác) -> ẩn từ lần đăng nhập thứ 2
    expect(
      shouldShowSampleOffer({
        lastSignInAt: sid2,
        metadata: { sample_offer_session: sid1 },
        hasAnyBatch: false,
      })
    ).toBe(false);

    // 4. sample_offer_done = true (đã bấm Dùng dữ liệu mẫu hoặc bỏ qua) -> ẩn kể cả cùng sid
    expect(
      shouldShowSampleOffer({
        lastSignInAt: sid1,
        metadata: { sample_offer_session: sid1, sample_offer_done: true },
        hasAnyBatch: false,
      })
    ).toBe(false);

    // 5. Đã có đợt nhập -> ẩn
    expect(
      shouldShowSampleOffer({
        lastSignInAt: sid1,
        metadata: {},
        hasAnyBatch: true,
      })
    ).toBe(false);

    // Thiếu last_sign_in_at -> ẩn an toàn
    expect(
      shouldShowSampleOffer({
        lastSignInAt: null,
        metadata: {},
        hasAnyBatch: false,
      })
    ).toBe(false);
  });

  it('buildSampleOfferMetadataUpdate luôn giữ nguyên các khóa cũ trong user_metadata', () => {
    const existing = {
      shop_name: 'Shop Gốm An Lạc',
      display_name: 'Minh Anh',
      default_deposit_budget: 8000000,
    };
    const next = buildSampleOfferMetadataUpdate(existing, {
      sample_offer_session: '2026-11-30T01:00:00Z',
    });
    expect(next).toEqual({
      shop_name: 'Shop Gốm An Lạc',
      display_name: 'Minh Anh',
      default_deposit_budget: 8000000,
      sample_offer_session: '2026-11-30T01:00:00Z',
    });
  });

  it('bước đầu tour Dashboard không nhắc dữ liệu mẫu khi lời mời ẩn và chuyển mục tiêu về Mở đợt nhập', () => {
    const rawStep1 = TOUR_STEPS_BY_SCREEN.dashboard[0];

    const withOffer = resolveTourStep('dashboard', rawStep1, { sampleOfferVisible: true });
    expect(withOffer?.whatYouDo).toContain('Dùng dữ liệu mẫu');

    const withoutOffer = resolveTourStep('dashboard', rawStep1, { sampleOfferVisible: false });
    expect(withoutOffer).not.toBeNull();
    expect(withoutOffer!.whatYouDo).toContain('Bấm Mở đợt nhập để tạo đợt đầu tiên');
    expect(withoutOffer!.targetSelector).toBe('[data-tour="db-open-batch"]');
    const combined = `${withoutOffer!.title} ${withoutOffer!.whatYouDo} ${withoutOffer!.whatToEnter} ${withoutOffer!.resultMeaning} ${withoutOffer!.targetHint}`.toLowerCase();
    expect(combined).not.toContain('dữ liệu mẫu');
  });

  it('Dashboard, /cong-viec dùng chung useSampleDataOffer; trạng thái rỗng dùng Mở đợt nhập; /settings có Tạo lại dữ liệu mẫu độc lập', () => {
    const root = process.cwd();
    const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

    const hookSrc = read('src/hooks/useSampleDataOffer.ts');
    const dashboardSrc = read('src/app/(workspace)/dashboard/page.tsx');
    const progressSrc = read('src/components/dashboard/DashboardBatchProgress.tsx');
    const congViecSrc = read('src/app/(workspace)/cong-viec/page.tsx');
    const settingsSrc = read('src/app/(workspace)/settings/page.tsx');
    const tourSrc = read('src/components/tour/GuidedTour.tsx');

    expect(hookSrc).toContain('shouldShowSampleOffer');
    expect(hookSrc).toContain('sample_offer_session');
    expect(hookSrc).toContain('sample_offer_done');
    expect(hookSrc).toContain('supabase.auth.updateUser');
    expect(hookSrc).toContain('seedStarterBatchForUser');

    expect(dashboardSrc).toContain('useSampleDataOffer');
    expect(dashboardSrc).toContain('sampleOffer.visible');
    expect(dashboardSrc).toContain('sampleOffer.dismiss');
    expect(progressSrc).toContain('Mở đợt nhập');

    expect(congViecSrc).toContain('useSampleDataOffer');
    expect(congViecSrc).toContain("sampleOffer.visible ? 'Tạo đợt nhập' : 'Mở đợt nhập'");

    expect(RECREATE_STARTER_DATA_BUTTON_LABEL).toBe('Tạo lại dữ liệu mẫu');
    expect(settingsSrc).toContain('RECREATE_STARTER_DATA_BUTTON_LABEL');
    expect(settingsSrc).not.toContain('useSampleDataOffer');
    expect(tourSrc).toContain('resolveTourStep');
  });
});
