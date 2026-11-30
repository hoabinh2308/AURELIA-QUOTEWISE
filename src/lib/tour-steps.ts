import { STARTER_DATA_BUTTON_LABEL } from '@/lib/starter-seed';

export type TourScreenKey = 'dashboard' | 'cong-viec' | 'batch-detail' | 'quyet-toan' | 'settings';

export interface TourStep {
  id: string;
  title: string;
  /** Việc bạn làm */
  whatYouDo: string;
  /** Nhập gì */
  whatToEnter: string;
  /** Kết quả nghĩa là gì */
  resultMeaning: string;
  /** Tóm tắt gộp 3 phần */
  description: string;
  targetHint: string;
  targetSelector: string;
  fallbackSelectors?: string[];
}

export interface ScreenTourState {
  currentStep: number;
  completed: boolean;
  skipped: boolean;
  updatedAt?: string;
}

export type TourProgressMap = Partial<Record<TourScreenKey, ScreenTourState>>;

function makeStep(
  step: Omit<TourStep, 'description'>
): TourStep {
  return {
    ...step,
    description: `${step.whatYouDo} ${step.whatToEnter} ${step.resultMeaning}`.trim(),
  };
}

export const TOUR_STEPS_BY_SCREEN: Record<TourScreenKey, TourStep[]> = {
  dashboard: [
    makeStep({
      id: 'db-1',
      title: 'Bắt đầu',
      whatYouDo: `Bấm “${STARTER_DATA_BUTTON_LABEL}” để xem ngay một đợt nhập có 3 xưởng, hoặc “Mở đợt nhập” để tự tạo.`,
      whatToEnter: `Với ${STARTER_DATA_BUTTON_LABEL.replace(/^Dùng\s+/i, '')} thì không cần nhập gì.`,
      resultMeaning: 'Bạn vào thẳng trang so sánh có kết luận.',
      targetHint: `Nút ${STARTER_DATA_BUTTON_LABEL} / Mở đợt nhập`,
      targetSelector: '[data-tour="db-starter-btn"]',
      fallbackSelectors: ['[data-tour="db-open-batch"]'],
    }),
    makeStep({
      id: 'db-2',
      title: 'Năm thẻ số',
      whatYouDo:
        'Đọc từ trái sang phải để biết hôm nay cần lo gì (tiền cần chuyển 7 ngày tới, lãi lô gần nhất, lô chờ giao hoặc nhận, mục cần đối chiếu, phương án chờ xác nhận).',
      whatToEnter: 'Không cần nhập; số liệu tự tổng hợp từ các đợt và báo giá của bạn.',
      resultMeaning: 'Số 0 nghĩa là chưa có dữ liệu, không phải lỗi.',
      targetHint: 'Năm thẻ số tổng quan',
      targetSelector: '[data-tour="db-kpis"]',
    }),
    makeStep({
      id: 'db-3',
      title: 'Tiến độ đợt',
      whatYouDo:
        'Nhìn thanh 6 chặng Báo giá → Chốt xưởng → Cọc → Giao → Nhận → Quyết toán, rồi bấm vào một đợt.',
      whatToEnter: 'Không cần nhập; chỉ cần chọn đợt bạn muốn tiếp tục.',
      resultMeaning: 'Mở đúng chặng mà đợt đang dừng.',
      targetHint: 'Tiến độ các đợt nhập',
      targetSelector: '[data-tour="db-recent-batches"]',
    }),
  ],
  'cong-viec': [
    makeStep({
      id: 'cv-1',
      title: 'Danh sách đợt và tạo đợt',
      whatYouDo:
        'Một đợt là một lần nhập một mặt hàng; bấm “Tạo đợt nhập” để tạo mới hoặc mở đợt trong danh sách.',
      whatToEnter: 'Tên mặt hàng, số lượng cần, giá bán dự kiến, lãi mục tiêu.',
      resultMeaning:
        'Hệ thống tính “trần giá vốn”, tức giá vốn tối đa mỗi sản phẩm để bạn vẫn đạt lãi mục tiêu.',
      targetHint: 'Nút Tạo đợt nhập',
      targetSelector: '[data-tour="cv-create-batch"]',
      fallbackSelectors: ['[data-tour="cv-batch-area"]'],
    }),
    makeStep({
      id: 'cv-2',
      title: 'Báo giá chờ',
      whatYouDo: 'Gắn báo giá chưa thuộc đợt nào vào một đợt bằng ô chọn.',
      whatToEnter: 'Chọn đợt nhập muốn gắn cho từng báo giá đang chờ.',
      resultMeaning: 'Số màu vàng ở thanh bên giảm dần khi mọi báo giá đã có đợt.',
      targetHint: 'Tab Báo giá chờ',
      targetSelector: '[data-tour="cv-tab-inbox"]',
    }),
    makeStep({
      id: 'cv-3',
      title: 'Tính nhanh trần giá vốn',
      whatYouDo: 'Gõ một câu như “nhập 200 cái giá 70k, ship 2 triệu, bán 150k”.',
      whatToEnter: 'Số lượng, giá nhập, phí giao và giá bán dự kiến theo câu tự nhiên hoặc từng ô.',
      resultMeaning:
        'AI điền các ô; ô viền đỏ là ô còn thiếu (hệ thống không tự điền số 0); thẻ giá vốn chuyển đỏ nếu vượt trần.',
      targetHint: 'Tab Tính nhanh trần giá vốn',
      targetSelector: '[data-tour="cv-quick-calc"]',
    }),
    makeStep({
      id: 'cv-4',
      title: 'Thêm báo giá mới',
      whatYouDo: 'Bấm “Thêm báo giá mới”, dán đoạn chat hoặc tải ảnh, PDF, Excel.',
      whatToEnter: 'Không cần chọn loại tài liệu, hệ thống tự nhận diện.',
      resultMeaning:
        'Số điện thoại và số tài khoản được che trước khi gửi AI; bạn chỉ kiểm lại những mục hệ thống chưa chắc.',
      targetHint: 'Nút Dán báo giá / Thêm báo giá mới',
      targetSelector: '[data-tour="cv-add-quote"]',
    }),
  ],
  'batch-detail': [
    makeStep({
      id: 'bd-1',
      title: 'Mục tiêu và giả định',
      whatYouDo: 'Mở thanh mục tiêu để điều chỉnh bài toán kinh doanh của đợt nhập.',
      whatToEnter: 'Giá bán, phí sàn, lãi mục tiêu, dự phòng phát sinh.',
      resultMeaning:
        'Hệ thống tính trần giá vốn và hạn mức chuyển hôm nay; đổi số thì bảng so sánh cập nhật.',
      targetHint: 'Thanh giả định và mục tiêu',
      targetSelector: '[data-tour="bd-assumptions"]',
    }),
    makeStep({
      id: 'bd-2',
      title: 'Kết luận và việc tiếp theo',
      whatYouDo: 'Đọc dòng “Nên chọn”, 4 con số và lý do.',
      whatToEnter: 'Không cần nhập; bám theo nút hành động trong mục “Việc tiếp theo”.',
      resultMeaning:
        'Kết luận chỉ dựa trên báo giá đủ dữ liệu, báo giá còn thiếu có thể làm kết luận đổi; mục “Việc tiếp theo” cho biết bước kế.',
      targetHint: 'Thẻ kết luận và việc tiếp theo',
      targetSelector: '[data-tour="bd-verdict"]',
      fallbackSelectors: ['[data-tour="bd-compare-matrix"]'],
    }),
    makeStep({
      id: 'bd-3',
      title: 'So sánh xưởng',
      whatYouDo: 'So nhóm “Đủ dữ liệu xác nhận” với nhóm “Chờ xác nhận” (khung vàng).',
      whatToEnter: 'Bấm vào thẻ xưởng để xem cấu thành chi phí hoặc rà các mục còn thiếu.',
      resultMeaning:
        'Thanh áp lực cho biết tiền cọc hôm nay so với hạn mức, xanh là còn dư, đỏ là vượt; bấm vào thẻ để xem cấu thành chi phí.',
      targetHint: 'Bảng so sánh xưởng',
      targetSelector: '[data-tour="bd-compare-matrix"]',
    }),
    makeStep({
      id: 'bd-4',
      title: 'Chuẩn bị trước cọc',
      whatYouDo:
        'Dùng 3 tab: Cước vận chuyển, Hồ sơ trước cọc và Hỏi xưởng (AI).',
      whatToEnter:
        'Nhập bậc cước; đối chiếu chứng từ và cam kết của xưởng trích từ chat; soạn tin nhắn hoặc thử đổi cọc/giá.',
      resultMeaning:
        'Hệ thống báo khoảng trống hoặc chồng bậc cước; chứng từ phải đối chiếu thì mới chốt được; thử đổi cọc hoặc giá không sửa báo giá gốc.',
      targetHint: 'Tab Chuẩn bị trước cọc',
      targetSelector: '[data-tour="bd-prep-tab"]',
    }),
    makeStep({
      id: 'bd-5',
      title: 'Theo dõi sau chốt',
      whatYouDo: 'Ghi riêng ba dòng thanh toán, vận chuyển, kiểm kho.',
      whatToEnter: 'Khoản đã thanh toán, trạng thái vận chuyển và số lượng kiểm kho thực nhận.',
      resultMeaning:
        'Khi hãng báo đã giao mà kho nhận 0 thì hiện một cảnh báo đỏ duy nhất kèm nút mở đối chiếu.',
      targetHint: 'Tab Theo dõi sau chốt',
      targetSelector: '[data-tour="bd-post-tab"]',
    }),
    makeStep({
      id: 'bd-6',
      title: 'Quyết toán và lãi thực',
      whatYouDo: 'Nhập đơn đã bán hoặc tải Excel sao kê.',
      whatToEnter: 'Số lượng bán, tiền thực nhận sau khi sàn khấu trừ và chi phí bán.',
      resultMeaning:
        'Giá vốn thực mỗi sản phẩm và lãi đóng góp thực, chỉ tính trên đơn đã có tiền quyết toán.',
      targetHint: 'Tab Quyết toán và lãi thực',
      targetSelector: '[data-tour="bd-settlement-tab"]',
    }),
  ],
  'quyet-toan': [
    makeStep({
      id: 'qt-1',
      title: 'Bộ lọc',
      whatYouDo: 'Chọn Tất cả, Đã có sao kê hoặc Chờ quyết toán để tìm đợt còn thiếu sao kê.',
      whatToEnter: 'Bấm trực tiếp vào trạng thái cần lọc.',
      resultMeaning: 'Danh sách thu gọn đúng các đợt cần bổ sung sao kê hoặc đã đối chiếu xong.',
      targetHint: 'Bộ lọc quyết toán',
      targetSelector: '[data-tour="qt-filter"]',
      fallbackSelectors: ['[data-tour="qt-header"]'],
    }),
    makeStep({
      id: 'qt-2',
      title: 'Hai tổng',
      whatYouDo: 'Đọc Tổng quyết toán và Tổng lãi đóng góp trên thanh tóm tắt.',
      whatToEnter: 'Không cần nhập; số liệu tự tổng hợp từ các đợt đã có sao kê.',
      resultMeaning:
        'Tổng quyết toán là tiền thực nhận sau khi sàn khấu trừ; tổng lãi đóng góp đã trừ giá vốn thực và chi phí. Đây không phải doanh thu.',
      targetHint: 'Tổng quyết toán và tổng lãi đóng góp',
      targetSelector: '[data-tour="qt-totals"]',
      fallbackSelectors: ['[data-tour="qt-header"]'],
    }),
    makeStep({
      id: 'qt-3',
      title: 'Mở từng đợt',
      whatYouDo: 'Bấm một dòng đợt nhập trong danh sách.',
      whatToEnter: 'Chọn đợt bạn cần xem hoặc cập nhật sao kê.',
      resultMeaning: 'Nhảy thẳng tới bước Quyết toán của đợt đó.',
      targetHint: 'Danh sách đợt quyết toán',
      targetSelector: '[data-tour="qt-list"]',
    }),
  ],
  settings: [
    makeStep({
      id: 'st-1',
      title: 'Thông tin shop',
      whatYouDo: 'Cập nhật hồ sơ cửa hàng của bạn.',
      whatToEnter: 'Tên shop, chủ shop, ngành hàng, SĐT hoặc Zalo.',
      resultMeaning: 'Tên shop hiện ở thanh bên.',
      targetHint: 'Khối Thông tin shop',
      targetSelector: '[data-tour="st-shop-info"]',
    }),
    makeStep({
      id: 'st-2',
      title: 'Hướng dẫn sử dụng',
      whatYouDo: 'Mở tab Hướng dẫn sử dụng để xem lộ trình 6 bước nhập hàng chuẩn.',
      whatToEnter: 'Dùng phím mũi tên trái phải để chuyển bước.',
      resultMeaning: 'Mỗi bước có ảnh chụp màn hình thật giúp bạn đối chiếu ngay khi thao tác.',
      targetHint: 'Tab Hướng dẫn sử dụng',
      targetSelector: '[data-tour="st-guide-tab"]',
    }),
    makeStep({
      id: 'st-3',
      title: 'Xem lại hướng dẫn',
      whatYouDo: 'Bấm “Xem lại hướng dẫn” hoặc “Làm lại khảo sát” khi cần mở lại từ đầu.',
      whatToEnter: 'Không cần nhập; bấm nút tương ứng để kích hoạt.',
      resultMeaning:
        'Nút “Xem lại hướng dẫn” bật lại tour; “Làm lại khảo sát” đặt lại các câu hỏi làm quen.',
      targetHint: 'Nút Xem lại hướng dẫn',
      targetSelector: '[data-tour="st-replay-controls"]',
    }),
  ],
};

export const BLOCKING_OVERLAY_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[data-tour-overlay="true"]',
].join(', ');

/**
 * Phát hiện có modal, ngăn kéo hoặc popover thao tác đang mở hay không để tạm dừng Guided Tour.
 */
export function hasBlockingOverlayInDom(doc?: Document | null): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!targetDoc) return false;
  const nodes = targetDoc.querySelectorAll<HTMLElement>(BLOCKING_OVERLAY_SELECTOR);
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    if (el.getAttribute('aria-hidden') === 'true') continue;
    if (el.closest('[data-guided-tour-root="true"]')) continue;
    return true;
  }
  return false;
}

/**
 * Chọn phần tử DOM phù hợp nhất cho bước tour (ưu tiên targetSelector, nếu chưa hiện thì dùng fallbackSelectors).
 */
export function findTourTargetElement(
  step: Pick<TourStep, 'targetSelector' | 'fallbackSelectors'>,
  doc?: Document | null
): HTMLElement | null {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!targetDoc) return null;
  const selectors = [step.targetSelector, ...(step.fallbackSelectors ?? [])];
  for (const sel of selectors) {
    if (!sel) continue;
    const el = targetDoc.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) return el;
  }
  return null;
}

export const DASHBOARD_STEP1_NO_SAMPLE_STEP: TourStep = makeStep({
  id: 'db-1',
  title: 'Bắt đầu',
  whatYouDo: 'Bấm Mở đợt nhập để tạo đợt đầu tiên.',
  whatToEnter: 'Tên mặt hàng, số lượng cần, giá bán dự kiến và lãi mục tiêu.',
  resultMeaning: 'Hệ thống mở đợt mới để bạn nhập báo giá và so sánh giá vốn.',
  targetHint: 'Nút Mở đợt nhập',
  targetSelector: '[data-tour="db-open-batch"]',
});

export const DASHBOARD_STEP1_WITH_BATCHES_STEP: TourStep = makeStep({
  id: 'db-1',
  title: 'Bắt đầu',
  whatYouDo: 'Đây là tổng quan các đợt nhập của bạn. Bấm vào một đợt để mở đúng chặng đang dừng.',
  whatToEnter: 'Không cần nhập; chọn trực tiếp một đợt ở danh sách bên dưới.',
  resultMeaning: 'Hệ thống mở đúng chặng mà đợt nhập đó đang xử lý.',
  targetHint: 'Đợt nhập gần đây',
  targetSelector: '[data-tour="db-batch-row"]',
  fallbackSelectors: ['[data-tour="db-recent-batches"]'],
});

export interface TourRectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TourPopoverPosition {
  placement: 'bottom' | 'top' | 'left' | 'right' | 'center';
  top: number;
  left: number;
  arrowLeft: number;
  arrowTop: number;
}

function boxesOverlap(a: TourRectBox, b: TourRectBox, margin = 8): boolean {
  return !(
    a.left + a.width <= b.left - margin ||
    a.left >= b.left + b.width + margin ||
    a.top + a.height <= b.top - margin ||
    a.top >= b.top + b.height + margin
  );
}

/**
 * Tính vị trí hộp hướng dẫn ở dưới hoặc cạnh phần tử được chiếu sáng,
 * đồng thời tránh đè lên vùng avoidRect (ví dụ hàng thẻ KPI trên Dashboard).
 */
export function computeTourPopoverPosition(params: {
  targetRect: TourRectBox | null;
  avoidRect?: TourRectBox | null;
  viewport: { w: number; h: number };
  popWidth: number;
  popHeight?: number;
}): TourPopoverPosition {
  const { targetRect, avoidRect = null, viewport, popWidth, popHeight = 265 } = params;
  const pad = 6;
  const gap = 14;
  const edge = 16;

  if (!targetRect) {
    return {
      placement: 'center',
      top: Math.max(24, viewport.h - popHeight - 24),
      left: Math.round((viewport.w - popWidth) / 2),
      arrowLeft: Math.round(popWidth / 2),
      arrowTop: Math.round(popHeight / 2),
    };
  }

  const targetTop = targetRect.top - pad;
  const targetBottom = targetRect.top + targetRect.height + pad;
  const targetLeft = targetRect.left - pad;
  const targetRight = targetRect.left + targetRect.width + pad;
  const targetCenterX = targetRect.left + targetRect.width / 2;
  const targetCenterY = targetRect.top + targetRect.height / 2;

  const centeredLeft = Math.min(
    Math.max(edge, targetCenterX - popWidth / 2),
    Math.max(edge, viewport.w - popWidth - edge)
  );
  const centeredTop = Math.min(
    Math.max(edge, targetCenterY - popHeight / 2),
    Math.max(edge, viewport.h - popHeight - edge)
  );
  const arrowLeft = Math.min(Math.max(24, targetCenterX - centeredLeft), popWidth - 24);
  const arrowTopFor = (top: number) => Math.min(Math.max(24, targetCenterY - top), popHeight - 24);

  const candidates: Array<TourPopoverPosition & { fits: boolean }> = [
    {
      placement: 'bottom',
      top: targetBottom + gap,
      left: centeredLeft,
      arrowLeft,
      arrowTop: 0,
      fits: targetBottom + gap + popHeight <= viewport.h - edge && targetBottom + gap >= edge,
    },
    {
      placement: 'top',
      top: targetTop - gap - popHeight,
      left: centeredLeft,
      arrowLeft,
      arrowTop: popHeight,
      fits: targetTop - gap - popHeight >= edge,
    },
    {
      placement: 'left',
      top: centeredTop,
      left: targetLeft - gap - popWidth,
      arrowLeft: popWidth,
      arrowTop: arrowTopFor(centeredTop),
      fits: targetLeft - gap - popWidth >= edge,
    },
    {
      placement: 'right',
      top: centeredTop,
      left: targetRight + gap,
      arrowLeft: 0,
      arrowTop: arrowTopFor(centeredTop),
      fits: targetRight + gap + popWidth <= viewport.w - edge,
    },
  ];

  // Khi đang ở cạnh trái/phải và avoidRect nằm ngay bên dưới, thử đẩy nhẹ hộp lên trên vùng avoidRect
  if (avoidRect) {
    const shiftedAboveAvoidTop = Math.max(edge, avoidRect.top - 10 - popHeight);
    if (targetLeft - gap - popWidth >= edge && shiftedAboveAvoidTop + popHeight <= avoidRect.top - 6) {
      candidates.push({
        placement: 'left',
        top: shiftedAboveAvoidTop,
        left: targetLeft - gap - popWidth,
        arrowLeft: popWidth,
        arrowTop: arrowTopFor(shiftedAboveAvoidTop),
        fits: true,
      });
    }
    if (targetRight + gap + popWidth <= viewport.w - edge && shiftedAboveAvoidTop + popHeight <= avoidRect.top - 6) {
      candidates.push({
        placement: 'right',
        top: shiftedAboveAvoidTop,
        left: targetRight + gap,
        arrowLeft: 0,
        arrowTop: arrowTopFor(shiftedAboveAvoidTop),
        fits: true,
      });
    }
  }

  const fitsAndClear = candidates.find(
    (c) =>
      c.fits &&
      (!avoidRect ||
        !boxesOverlap({ top: c.top, left: c.left, width: popWidth, height: popHeight }, avoidRect))
  );
  if (fitsAndClear) return fitsAndClear;

  // Nếu mọi hướng sát phần tử đều đè vùng KPI cần tránh, đặt hộp ngay dưới vùng KPI để không che KPI
  if (avoidRect) {
    const belowAvoidTop = avoidRect.top + avoidRect.height + gap;
    if (belowAvoidTop + popHeight <= viewport.h - edge) {
      return {
        placement: 'center',
        top: belowAvoidTop,
        left: centeredLeft,
        arrowLeft,
        arrowTop: 0,
      };
    }
  }

  const firstFit = candidates.find((c) => c.fits);
  if (firstFit) return firstFit;

  const fallbackTop = Math.max(76, Math.min(viewport.h - popHeight - 20, targetTop + 24));
  return {
    placement: 'center',
    top: fallbackTop,
    left: centeredLeft,
    arrowLeft,
    arrowTop: arrowTopFor(fallbackTop),
  };
}

/**
 * Giải quyết nội dung bước tour trên Dashboard theo trạng thái thực tế:
 * đã có đợt (>= 1 đợt) -> giới thiệu tổng quan các đợt;
 * chưa có đợt và lời mời trải nghiệm ẩn -> hướng dẫn Mở đợt nhập.
 */
export function resolveTourStep(
  screenKey: TourScreenKey | null,
  step: TourStep | null,
  options?: { sampleOfferVisible?: boolean; hasBatches?: boolean }
): TourStep | null {
  if (!step) return null;
  if (screenKey === 'dashboard' && step.id === 'db-1') {
    if (options?.hasBatches) {
      return DASHBOARD_STEP1_WITH_BATCHES_STEP;
    }
    if (options?.sampleOfferVisible === false) {
      return DASHBOARD_STEP1_NO_SAMPLE_STEP;
    }
  }
  return step;
}

export function resolveTourScreenFromPath(pathname: string | null | undefined): TourScreenKey | null {
  if (!pathname) return null;
  if (pathname === '/dashboard') return 'dashboard';
  if (pathname.startsWith('/cong-viec')) return 'cong-viec';
  if (pathname.startsWith('/batches/')) return 'batch-detail';
  if (pathname.startsWith('/quyet-toan')) return 'quyet-toan';
  if (pathname.startsWith('/settings')) return 'settings';
  return null;
}

export function computeNextTourProgress(
  current: TourProgressMap | Record<string, unknown> | null | undefined,
  screenKey: TourScreenKey,
  action: 'next' | 'complete' | 'skip' | 'reset_all',
  stepCount: number
): TourProgressMap {
  if (action === 'reset_all') {
    return {};
  }

  const base = (current ?? {}) as TourProgressMap;
  const existing = base[screenKey] ?? { currentStep: 0, completed: false, skipped: false };
  const nowIso = new Date().toISOString();

  if (action === 'skip') {
    return {
      ...base,
      [screenKey]: {
        currentStep: existing.currentStep,
        completed: false,
        skipped: true,
        updatedAt: nowIso,
      },
    };
  }

  if (action === 'complete' || existing.currentStep + 1 >= stepCount) {
    return {
      ...base,
      [screenKey]: {
        currentStep: Math.max(0, stepCount - 1),
        completed: true,
        skipped: false,
        updatedAt: nowIso,
      },
    };
  }

  return {
    ...base,
    [screenKey]: {
      currentStep: existing.currentStep + 1,
      completed: false,
      skipped: false,
      updatedAt: nowIso,
    },
  };
}
