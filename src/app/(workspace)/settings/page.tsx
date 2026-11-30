'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Loader2,
  LogOut,
  Save,
  Sparkles,
  Store,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  DELETE_STARTER_DATA_BUTTON_LABEL,
  deleteStarterBatchesForUser,
  listStarterBatches,
  RECREATE_STARTER_DATA_BUTTON_LABEL,
  seedStarterBatchForUser,
  STARTER_BATCH_PREFIX,
} from '@/lib/starter-seed';
import { formatDbError } from '@/components/layout/db-error';
import { useDrawer } from '@/components/layout/DrawerContext';
import { normalizeUiMode, type UiMode } from '@/lib/ui-mode-hints';
import {
  SHOW_ADVANCED_TOOLS,
  SHOW_STATUS_DONUT,
  SHOW_UI_MODE_SWITCHER,
  getEffectiveUiMode,
} from '@/lib/feature-flags';
import GuideRoadmap, { type GuideRoadmapStep } from '@/components/settings/GuideRoadmap';
import {
  isUserProfilesTableKnownMissing,
  markUserProfilesUnavailable,
  mergeLocalProfile,
  readLocalProfile,
} from '@/lib/local-profile-store';

type TabKey = 'account' | 'guide';

const GUIDE_STEPS: GuideRoadmapStep[] = [
  {
    id: 'step-1',
    stepNumber: 1,
    shortTitle: 'Xem tổng quan',
    title: 'Theo dõi tổng quan trên Dashboard',
    summary: 'Nắm nhanh tình hình tiền cần chi, lãi lô gần nhất và tiến độ từng đợt nhập.',
    bullets: [
      'Xem 5 chỉ số chính ở đầu trang: Tiền cần chuyển 7 ngày tới, Lãi đóng góp lô gần nhất, Lô chờ giao/nhận, Mục cần đối chiếu và Phương án Chờ xác nhận.',
      SHOW_STATUS_DONUT
        ? 'Chuyển qua lại 2 góc nhìn biểu đồ bên trái (Lịch chi 7 ngày / Lãi theo lô) và xem phân bổ trạng thái đợt ở bên phải.'
        : 'Chuyển qua lại 2 góc nhìn biểu đồ (Lịch chi 7 ngày / Lãi theo lô) để theo dõi dòng tiền và hiệu quả từng lô.',
      'Bấm vào từng đợt trong danh sách Đợt nhập gần đây để xem tiến độ 6 chặng hoặc bấm chuông Thông báo ở góc trên phải để mở nhanh báo giá chờ.',
    ],
    screenshotCaption: 'Tổng quan QuoteWise: chỉ số dòng tiền 7 ngày, biểu đồ chi và tiến độ từng đợt nhập.',
    screenshotSrc: '/images/guide/step-1.png',
    screenshotAlt: 'Ảnh chụp màn hình Tổng quan QuoteWise',
  },
  {
    id: 'step-2',
    stepNumber: 2,
    shortTitle: 'Tạo đợt & trần giá vốn',
    title: 'Tạo đợt nhập hàng & Tính nhanh trần giá vốn',
    summary: 'Xác định rõ số lượng cần nhập và mức giá nhập tối đa không bị lỗ trước khi hỏi xưởng.',
    bullets: [
      'Vào mục Đợt nhập → bấm Tạo đợt nhập và hoàn tất 2 bước ngắn: (1) Mặt hàng & số lượng dự kiến, (2) Mục tiêu ưu tiên, nguồn hàng và hạn mức chuyển hôm nay.',
      'Nếu muốn nhẩm giá trước khi mở đợt, chuyển sang tab Tính nhanh trần giá vốn, nhập giá bán dự kiến, phí sàn và lãi mong muốn để biết ngay trần giá nhập tối đa.',
      ...(SHOW_ADVANCED_TOOLS
        ? [
            'Nếu ghép hàng từ nhiều xưởng chung một chuyến vận chuyển, dùng tab Gom nhiều xưởng để phân bổ cước theo cân, giá trị hoặc số kiện.',
          ]
        : []),
    ],
    screenshotCaption: 'Màn hình Tính nhanh trần giá vốn & tạo đợt nhập với ngưỡng giá an toàn.',
    screenshotSrc: '/images/guide/step-2.png',
    screenshotAlt: 'Ảnh chụp màn hình Đợt nhập & Tính nhanh trần giá vốn',
  },
  {
    id: 'step-3',
    stepNumber: 3,
    shortTitle: 'Dán báo giá & AI tách số',
    title: 'Thêm báo giá mới (bằng AI hoặc tự nhập tay)',
    summary: 'Lưu báo giá từ Zalo, WeChat, 1688, ảnh/PDF hoặc nhập tay trực tiếp chỉ trong 2 bước.',
    bullets: [
      'Khi nhận báo giá mà chưa tạo đợt nhập, cứ bấm Dán báo giá để lưu tạm vào Báo giá chờ rồi gắn vào đợt sau (hoặc nhập hàng loạt từ Excel/CSV).',
      'Bước 1 (Dán báo giá AI): dán nội dung tin nhắn hoặc tải ảnh/PDF để AI tự tách giá và phí ẩn (hệ thống tự che SĐT, email, STK). Nếu muốn tự gõ số, bấm "Bỏ qua AI, tự nhập tay" để sang thẳng Bước 2.',
      'Bước 2 (Nhập & kiểm tra số liệu): nhập hoặc rà lại đơn giá, MOQ, phí giao, VAT, tỷ lệ cọc. Di chuột vào dấu ? cạnh mỗi mục nếu cần xem giải thích nhanh.',
      'Chỉ mở "Tùy chọn nâng cao" ở cuối Bước 2 khi xưởng có nhiều bậc giá theo số lượng, nhiều mức cọc, phí phát sinh hoặc cần lưu ghi chú riêng.',
    ],
    screenshotCaption: 'Ngăn thêm báo giá: đối chiếu bằng chứng đã che thông tin nhạy cảm & Phần 1 thông tin cốt lõi.',
    screenshotSrc: '/images/guide/step-3.png',
    screenshotAlt: 'Ảnh chụp màn hình Thêm báo giá & kiểm tra số liệu',
  },
  {
    id: 'step-4',
    stepNumber: 4,
    shortTitle: 'So sánh & chốt xưởng',
    title: 'So sánh xưởng, đối chiếu chứng từ & Chốt cọc',
    summary: 'Đặt các xưởng lên cùng một mặt bằng giá vốn thật và tiền phải chuyển hôm nay.',
    bullets: [
      'Mở chi tiết đợt nhập → Bước 1 (So sánh & chọn xưởng): đối chiếu Phải chuyển hôm nay với ngân sách của bạn và Chi phí đã biết / SP với trần giá vốn.',
      'Các phương án thiếu thông tin hoặc chưa xác nhận sẽ tách riêng ở nhóm Chờ xác nhận, không bị tính nhầm phí bằng 0.',
      'Chuyển sang Bước 2 (Cước, chứng từ & hỏi xưởng) để nhập bảng cước (gồm cân quy đổi), tải chứng từ bắt buộc trước cọc, lưu sổ cam kết và sao chép câu hỏi do AI soạn sẵn gửi lại xưởng.',
      'Khi đã đủ chứng từ và chốt điều khoản, bấm Chốt xưởng để đóng băng phiên bản v1 và xuất file Excel hoặc PDF đơn chốt ở menu Xuất file.',
    ],
    screenshotCaption: 'Ma trận so sánh xưởng: khoảng giá vốn kèm dự phòng, thanh áp lực cọc & chuyển mức cọc.',
    screenshotSrc: '/images/guide/step-4.png',
    screenshotAlt: 'Ảnh chụp màn hình Bảng so sánh xưởng & Chốt cọc',
  },
  {
    id: 'step-5',
    stepNumber: 5,
    shortTitle: 'Theo dõi sau chốt',
    title: 'Theo dõi sau khi chốt (Thanh toán, Vận đơn, Kiểm kho)',
    summary: 'Tách bạch 3 dòng thực tế sau khi đặt cọc để không bao giờ nhầm hàng giao với hàng bán được.',
    bullets: [
      'Mở Bước 3 (Sau khi chốt) trong chi tiết đợt nhập để ghi nhận từng đợt chuyển tiền, mã vận đơn giao hàng và phiếu kiểm kho thực nhận.',
      'Hệ thống tự cảnh báo nếu hãng vận chuyển báo đã giao nhưng kho ghi nhận 0 kiện, kèm nút mở hồ sơ sự cố đối chiếu điều khoản đã chốt.',
      'Chỉ số lượng hàng kiểm kho dùng được mới được đưa vào phép tính giá vốn thực tế cho bước quyết toán.',
    ],
    screenshotCaption: 'Bước 3 Sau khi chốt: 3 dòng Thanh toán, Vận đơn, Kiểm kho & cảnh báo lệch giao nhận.',
    screenshotSrc: '/images/guide/step-5.png',
    screenshotAlt: 'Ảnh chụp màn hình Theo dõi sau chốt & Kiểm kho',
  },
  {
    id: 'step-6',
    stepNumber: 6,
    shortTitle: 'Quyết toán & lãi thực',
    title: 'Quyết toán sao kê sàn & Tính lãi thực',
    summary: 'Đối chiếu tiền sàn trả về với giá vốn thực tế và chi phí bán hàng của từng lô.',
    bullets: [
      'Mở mục Quyết toán trên thanh điều hướng hoặc Bước 4 trong chi tiết đợt nhập.',
      'Nhập dữ liệu sao kê đơn hàng từ sàn (tiền khách trả, tiền quyết toán, phí sàn thực thu, chi phí quảng cáo và đóng gói).',
      'Hệ thống chỉ tính giá vốn trên hàng kiểm kho dùng được và chỉ tính lãi đóng góp khi đơn đã có tiền quyết toán; sau khi chốt xưởng, kiểm kho và nhập sao kê sàn, lãi thật của từng đợt sẽ tự động đối chiếu tại mục Quyết toán.',
    ],
    screenshotCaption: 'Màn hình Quyết toán sao kê sàn & đối chiếu lãi đóng góp thực tế trên hàng dùng được.',
    screenshotSrc: '/images/guide/step-6.png',
    screenshotAlt: 'Ảnh chụp màn hình Quyết toán & Lãi đóng góp thực tế',
  },
];

function SettingsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { uiMode, setUiMode, reopenOnboarding, resetGuidedTours } = useDrawer();
  const urlTab = searchParams.get('tab');
  const activeTab: TabKey = urlTab === 'guide' ? 'guide' : 'account';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedUiMode, setSelectedUiMode] = useState<UiMode>(() => getEffectiveUiMode(uiMode));
  const [shopName, setShopName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [shopCategory, setShopCategory] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [telemetryOptOut, setTelemetryOptOut] = useState(false);
  const [starterBatchCount, setStarterBatchCount] = useState(0);
  const [confirmDeleteStarter, setConfirmDeleteStarter] = useState(false);
  const [deletingStarter, setDeletingStarter] = useState(false);
  const [recreatingStarter, setRecreatingStarter] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [starterNotice, setStarterNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active || !user) return;
      const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
      setShopName(typeof meta.shop_name === 'string' ? meta.shop_name : '');
      setDisplayName(typeof meta.display_name === 'string' ? meta.display_name : '');
      setShopCategory(typeof meta.shop_category === 'string' ? meta.shop_category : '');
      setShopPhone(typeof meta.shop_phone === 'string' ? meta.shop_phone : '');
      setTelemetryOptOut(meta.telemetry_opt_out === true);

      const starterRes = await listStarterBatches(supabase);
      if (active && !starterRes.error) {
        setStarterBatchCount(starterRes.batches.length);
      }

      if (SHOW_UI_MODE_SWITCHER) {
        const localProf = readLocalProfile(user.id);
        if (localProf.ui_mode) {
          setSelectedUiMode(getEffectiveUiMode(normalizeUiMode(localProf.ui_mode)));
        }
        if (!isUserProfilesTableKnownMissing()) {
          const { data: prof, error: profErr } = await supabase
            .from('user_profiles')
            .select('ui_mode')
            .eq('user_id', user.id)
            .maybeSingle();
          if (profErr) markUserProfilesUnavailable(profErr);
          if (!active) return;
          if (prof && (prof.ui_mode === 'basic' || prof.ui_mode === 'full' || prof.ui_mode === 'advanced')) {
            setSelectedUiMode(getEffectiveUiMode(normalizeUiMode(prof.ui_mode)));
          }
        }
      }
      if (!active) return;
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  function switchTab(next: TabKey) {
    setNotice(null);
    setStarterNotice(null);
    router.replace(`/settings?tab=${next}`);
  }

  async function handleReplayGuidedTour() {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await supabase
        .from('user_profiles')
        .upsert({ user_id: user.id, tour_progress: {} }, { onConflict: 'user_id' });
    }
    await resetGuidedTours?.();
    setNotice({
      type: 'ok',
      text: 'Đã bật lại hướng dẫn từng màn hình.',
    });
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!shopName.trim() && !displayName.trim()) {
      setNotice({ type: 'err', text: 'Vui lòng nhập ít nhất Tên shop hoặc Tên chủ shop.' });
      return;
    }

    setSaving(true);
    setNotice(null);
    const supabase = createClient();
    const {
      data: { user: curUser },
    } = await supabase.auth.getUser();
    const { error } = await supabase.auth.updateUser({
      data: {
        shop_name: shopName.trim(),
        display_name: displayName.trim() || shopName.trim(),
        shop_category: shopCategory.trim(),
        shop_phone: shopPhone.trim(),
        telemetry_opt_out: telemetryOptOut,
      },
    });
    if (!error && curUser && SHOW_UI_MODE_SWITCHER) {
      mergeLocalProfile(curUser.id, { ui_mode: selectedUiMode, onboarding_completed: true });
      if (!isUserProfilesTableKnownMissing()) {
        const { error: profErr } = await supabase
          .from('user_profiles')
          .upsert({ user_id: curUser.id, ui_mode: selectedUiMode, onboarding_completed: true }, { onConflict: 'user_id' });
        if (profErr) markUserProfilesUnavailable(profErr);
      }
      setUiMode?.(selectedUiMode);
    }
    setSaving(false);
    if (error) {
      setNotice({ type: 'err', text: error.message });
    } else {
      setNotice({ type: 'ok', text: 'Đã lưu thông tin cửa hàng và tài khoản.' });
      router.refresh();
    }
  }

  async function handleDeleteStarterData() {
    if (deletingStarter) return;
    setDeletingStarter(true);
    setStarterNotice(null);
    const supabase = createClient();
    const { deletedCount, error } = await deleteStarterBatchesForUser(supabase);
    setDeletingStarter(false);
    setConfirmDeleteStarter(false);
    if (error) {
      const refreshed = await listStarterBatches(supabase);
      if (!refreshed.error) {
        setStarterBatchCount(refreshed.batches.length);
      }
      setStarterNotice({ type: 'err', text: formatDbError(error) });
      return;
    }
    setStarterBatchCount(0);
    setStarterNotice({
      type: 'ok',
      text:
        deletedCount > 0
          ? `Đã xóa ${deletedCount} đợt "${STARTER_BATCH_PREFIX}" và các báo giá đi kèm.`
          : `Không còn đợt nào bắt đầu bằng "${STARTER_BATCH_PREFIX}".`,
    });
    router.refresh();
  }

  async function handleRecreateStarterData() {
    if (recreatingStarter || deletingStarter) return;
    setRecreatingStarter(true);
    setStarterNotice(null);
    const supabase = createClient();
    const { batchId, error } = await seedStarterBatchForUser(supabase);
    setRecreatingStarter(false);
    if (error || !batchId) {
      setStarterNotice({ type: 'err', text: formatDbError(error) });
      return;
    }
    const refreshed = await listStarterBatches(supabase);
    setStarterBatchCount(!refreshed.error ? refreshed.batches.length : 1);
    setStarterNotice({
      type: 'ok',
      text: `Đã tạo lại đợt "${STARTER_BATCH_PREFIX}" kèm 3 báo giá mẫu.`,
    });
    router.push(`/batches/${batchId}`);
  }

  async function logout() {
    await createClient().auth.signOut();
    router.replace('/');
    router.refresh();
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="h-16 animate-pulse rounded-[20px] bg-[#DCE6F5]" />
        <div className="h-72 animate-pulse rounded-[20px] bg-[#DCE6F5]" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[26px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#0B1321] sm:text-[32px]">
          Tài khoản và cài đặt
        </h1>

        <button
          type="button"
          onClick={logout}
          className="btn-ghost text-xs text-[#A4202E] hover:border-[#F5C2C7] hover:bg-[#FDECEE] hover:text-[#A4202E] sm:text-sm"
        >
          <LogOut size={15} /> Đăng xuất
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 rounded-[16px] border border-[#DCE6F5] bg-white p-1.5">
        <button
          type="button"
          onClick={() => switchTab('account')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-xs font-bold transition-colors sm:text-sm ${
            activeTab === 'account'
              ? 'bg-[#0B47CF] text-white'
              : 'text-[#475569] hover:bg-[#F5F8FE] hover:text-[#0B1321]'
          }`}
        >
          <Store size={16} /> Thông tin shop
        </button>
        <button
          type="button"
          data-tour="st-guide-tab"
          onClick={() => switchTab('guide')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-xs font-bold transition-colors sm:text-sm ${
            activeTab === 'guide'
              ? 'bg-[#0B47CF] text-white'
              : 'text-[#475569] hover:bg-[#F5F8FE] hover:text-[#0B1321]'
          }`}
        >
          <BookOpen size={16} /> Hướng dẫn sử dụng
        </button>
      </div>

      {notice && (
        <div
          className={`flex items-start gap-2.5 rounded-[14px] px-4 py-3 text-xs font-semibold sm:text-sm ${
            notice.type === 'ok' ? 'bg-[#E6F6EC] text-[#15803D]' : 'bg-[#FDECEE] text-[#A4202E]'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
          ) : (
            <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* TAB 1: Shop & Account Settings */}
      {activeTab === 'account' && (
        <div className="space-y-5">
          <form onSubmit={saveProfile} className="card space-y-5 p-5 sm:p-6">
          <div className="border-b border-[#DCE6F5] pb-3">
            <h2 className="text-base font-bold text-[#0B1321]">Thông tin shop</h2>
          </div>

          <div data-tour="st-shop-info" className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="shop-name">
                Tên shop
              </label>
              <input
                id="shop-name"
                className="input"
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
              />
            </div>

            <div>
              <label className="label" htmlFor="owner-name">
                Tên chủ shop
              </label>
              <input
                id="owner-name"
                className="input"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div>
              <label className="label" htmlFor="shop-category">
                Ngành hàng chính
              </label>
              <input
                id="shop-category"
                className="input"
                type="text"
                value={shopCategory}
                onChange={(e) => setShopCategory(e.target.value)}
              />
            </div>

            <div>
              <label className="label" htmlFor="shop-phone">
                Số điện thoại hoặc Zalo
              </label>
              <input
                id="shop-phone"
                className="input"
                type="text"
                value={shopPhone}
                onChange={(e) => setShopPhone(e.target.value)}
              />
            </div>
          </div>

          <div
            data-tour="st-ui-mode"
            className="space-y-3 rounded-[14px] border border-[#DCE6F5] bg-[#F5F8FE] p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#0B1321]">
                {SHOW_UI_MODE_SWITCHER ? 'Chế độ giao diện làm việc' : 'Khảo sát & hướng dẫn'}
              </div>
              <div data-tour="st-replay-controls" className="flex flex-wrap items-center gap-3">
                {reopenOnboarding && (
                  <button
                    type="button"
                    onClick={reopenOnboarding}
                    className="text-xs font-semibold text-[#0B47CF] hover:underline"
                  >
                    Làm lại khảo sát
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleReplayGuidedTour}
                  className="text-xs font-semibold text-[#0B47CF] hover:underline"
                >
                  Xem lại hướng dẫn
                </button>
              </div>
            </div>

            {SHOW_UI_MODE_SWITCHER && (
              <div className="grid gap-2.5 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setSelectedUiMode('basic')}
                  className={`rounded-[10px] border p-3 text-left text-xs transition-colors ${
                    selectedUiMode === 'basic'
                      ? 'border-2 border-[#0B47CF] bg-white font-semibold text-[#0B1321]'
                      : 'border-[#DCE6F5] bg-white/70 text-[#475569]'
                  }`}
                >
                  <div className="font-bold text-[#0B1321]">Chế độ cơ bản</div>
                  <div className="mt-0.5 text-[11px] text-[#475569]">
                    Tính nhanh giá nhập tối đa và so sánh nhập thử với nhập lớn.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUiMode('full')}
                  className={`rounded-[10px] border p-3 text-left text-xs transition-colors ${
                    selectedUiMode === 'full'
                      ? 'border-2 border-[#0B47CF] bg-white font-semibold text-[#0B1321]'
                      : 'border-[#DCE6F5] bg-white/70 text-[#475569]'
                  }`}
                >
                  <div className="font-bold text-[#0B1321]">Chế độ đầy đủ</div>
                  <div className="mt-0.5 text-[11px] text-[#475569]">
                    So sánh nhiều mức cọc, chi phí chi tiết, bảng cước và tỷ giá.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUiMode('advanced')}
                  className={`rounded-[10px] border p-3 text-left text-xs transition-colors ${
                    selectedUiMode === 'advanced'
                      ? 'border-2 border-[#0B47CF] bg-white font-semibold text-[#0B1321]'
                      : 'border-[#DCE6F5] bg-white/70 text-[#475569]'
                  }`}
                >
                  <div className="font-bold text-[#0B1321]">Chế độ chuyên sâu</div>
                  <div className="mt-0.5 text-[11px] text-[#475569]">
                    Ghép nhiều xưởng, xem dòng tiền theo lô, nhập Excel/CSV và bộ nhớ shop.
                  </div>
                </button>
              </div>
            )}
          </div>

          <div className="rounded-[14px] border border-[#DCE6F5] bg-[#F5F8FE] p-3.5">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[#0B47CF]"
                checked={!telemetryOptOut}
                onChange={(e) => setTelemetryOptOut(!e.target.checked)}
              />
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-[#0B1321]">
                  Cho phép ghi nhận sự kiện thao tác ẩn danh để cải thiện tốc độ rà soát
                </div>
                <p className="leading-relaxed text-[#475569]">
                  Chỉ ghi số liệu ẩn danh để cải thiện tốc độ, không lưu tên shop hay nội dung báo giá.
                </p>
              </div>
            </label>
          </div>

            <div className="flex justify-end border-t border-[#DCE6F5] pt-4">
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                Lưu thông tin shop
              </button>
            </div>
          </form>

          <div className="card space-y-3 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-[#0B1321] sm:text-base">
                  {DELETE_STARTER_DATA_BUTTON_LABEL}
                </h2>
                <p className="text-xs text-[#475569]">
                  {starterBatchCount > 0
                    ? `Hiện có ${starterBatchCount} đợt bắt đầu bằng "${STARTER_BATCH_PREFIX}". Xóa sẽ gỡ đợt và các báo giá đi kèm.`
                    : `Hiện có 0 đợt bắt đầu bằng "${STARTER_BATCH_PREFIX}".`}
                </p>
              </div>

              {starterBatchCount > 0 ? (
                confirmDeleteStarter ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingStarter}
                      onClick={handleDeleteStarterData}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] bg-[#A4202E] px-3.5 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
                    >
                      {deletingStarter ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      <span>Xác nhận xóa</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingStarter}
                      onClick={() => setConfirmDeleteStarter(false)}
                      className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={deletingStarter}
                    onClick={() => {
                      setStarterNotice(null);
                      setConfirmDeleteStarter(true);
                    }}
                    className="btn-ghost min-h-[38px] text-xs text-[#A4202E] hover:border-[#F5C2C7] hover:bg-[#FDECEE] hover:text-[#A4202E] disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    <span>{DELETE_STARTER_DATA_BUTTON_LABEL}</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  disabled={recreatingStarter}
                  onClick={handleRecreateStarterData}
                  className="btn-ghost min-h-[38px] text-xs text-[#0B47CF] disabled:opacity-50"
                >
                  {recreatingStarter ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Sparkles size={14} />
                  )}
                  <span>{RECREATE_STARTER_DATA_BUTTON_LABEL}</span>
                </button>
              )}
            </div>

            {starterNotice && (
              <div
                role="alert"
                className={`flex items-start gap-2 rounded-[12px] px-3.5 py-2.5 text-xs font-semibold ${
                  starterNotice.type === 'ok'
                    ? 'bg-[#E6F6EC] text-[#15803D]'
                    : 'bg-[#FDECEE] text-[#A4202E]'
                }`}
              >
                {starterNotice.type === 'ok' ? (
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                )}
                <span>{starterNotice.text}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Visual Winding S-Curve Roadmap with Step Pop-ups */}
      {activeTab === 'guide' && (
        <div className="card space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
            <h2 className="text-base font-bold text-[#0B1321]">Hướng dẫn sử dụng</h2>
            <button
              type="button"
              onClick={handleReplayGuidedTour}
              className="btn-ghost min-h-[34px] px-3 py-1.5 text-xs text-[#0B47CF]"
            >
              Xem lại hướng dẫn
            </button>
          </div>

          <GuideRoadmap steps={GUIDE_STEPS} />
        </div>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-16 animate-pulse rounded-[20px] bg-[#DCE6F5]" />
          <div className="h-72 animate-pulse rounded-[20px] bg-[#DCE6F5]" />
        </div>
      }
    >
      <SettingsInner />
    </Suspense>
  );
}
