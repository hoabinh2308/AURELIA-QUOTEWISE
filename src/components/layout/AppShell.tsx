'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Bell,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  Inbox,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Receipt,
  SlidersHorizontal,
  Sparkles,
  Store,
  UserCog,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { IMAGES } from '@/lib/images';
import { formatVND } from '@/lib/economics-engine';
import type { Quote } from '@/types/database';
import { DrawerCtx } from './DrawerContext';
import QuoteExtractionDrawer from '@/components/quotes/QuoteExtractionDrawer';
import OnboardingModal from '@/components/onboarding/OnboardingModal';
import GuidedTour from '@/components/tour/GuidedTour';
import { resolveTourScreenFromPath, type TourProgressMap } from '@/lib/tour-steps';
import { normalizeUiMode, type UiMode } from '@/lib/ui-mode-hints';
import { SHOW_UI_MODE_SWITCHER, getEffectiveUiMode } from '@/lib/feature-flags';
import { parseBatchIdFromPathname } from '@/lib/quote-drawer-defaults';
import { missingLabels } from '@/components/quotes/UnassignedQuotesList';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import {
  isUserProfilesTableKnownMissing,
  markUserProfilesUnavailable,
  mergeLocalProfile,
  readLocalProfile,
} from '@/lib/local-profile-store';

const UI_MODE_META: Record<
  UiMode,
  { label: string; shortLabel: string; desc: string; badgeCls: string }
> = {
  basic: {
    label: 'Chế độ: Cơ bản',
    shortLabel: 'Cơ bản',
    desc: 'Gọn nhẹ · Tính trần giá vốn & so sánh nhanh',
    badgeCls: 'border-[#CBD5E1] bg-[#F8FAFE] text-[#334155] hover:border-[#94A3B8]',
  },
  full: {
    label: 'Chế độ: Đầy đủ',
    shortLabel: 'Đầy đủ',
    desc: 'Đủ bảng cước, biến thể cọc, chứng từ & tỷ giá',
    badgeCls: 'border-[#93B8F4] bg-[#ECF3FE] text-[#0B47CF] hover:border-[#0B47CF]',
  },
  advanced: {
    label: 'Chế độ: Chuyên sâu',
    shortLabel: 'Chuyên sâu',
    desc: 'Mở sẵn Gom nhiều xưởng, Bộ nhớ shop & Dòng tiền',
    badgeCls: 'border-[#E8D9B8] bg-[#FBF7EE] text-[#856224] hover:border-[#C9A96E]',
  },
};

export default function AppShell({
  email,
  shopName = '',
  displayName = '',
  children,
}: {
  email: string;
  shopName?: string;
  displayName?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = useState<{
    open: boolean;
    quote?: Quote;
    batchId?: string | null;
    focusField?: string | null;
    focusReviewQueue?: boolean;
  }>({ open: false });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [inboxQuotes, setInboxQuotes] = useState<Quote[]>([]);
  const [warningQuotes, setWarningQuotes] = useState<Quote[]>([]);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [uiMode, setUiMode] = useState<UiMode>(() => getEffectiveUiMode());
  const effectiveUiMode = getEffectiveUiMode(uiMode);
  const [onboardingUser, setOnboardingUser] = useState<{
    id: string;
    metadata: Record<string, unknown> | null;
  } | null>(null);
  const [legacyNoticeId, setLegacyNoticeId] = useState<string | null>(null);
  const [tourUserId, setTourUserId] = useState<string | null>(null);
  const [tourProgress, setTourProgress] = useState<TourProgressMap>({});

  const topActionsRef = useRef<HTMLDivElement>(null);

  const greetingName =
    shopName.trim() || displayName.trim() || (email ? email.split('@')[0] : 'Chủ shop');
  const userInitial = greetingName ? greetingName[0].toUpperCase() : 'Q';

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active || !user) return;
      setTourUserId(user.id);
      const meta = (user.user_metadata ?? null) as Record<string, unknown> | null;
      const localProfile = readLocalProfile(user.id);
      let profile: {
        ui_mode?: string | null;
        onboarding_completed?: boolean | null;
        legacy_mode_notified?: boolean | null;
        tour_progress?: unknown;
      } | null = null;

      if (!isUserProfilesTableKnownMissing()) {
        const { data, error } = await supabase
          .from('user_profiles')
          .select('ui_mode, onboarding_completed, legacy_mode_notified, tour_progress')
          .eq('user_id', user.id)
          .maybeSingle();
        if (error) {
          markUserProfilesUnavailable(error);
        } else {
          profile = data;
        }
      }

      if (!active) return;
      const effectiveTour =
        (profile?.tour_progress && typeof profile.tour_progress === 'object'
          ? (profile.tour_progress as TourProgressMap)
          : localProfile.tour_progress) ?? {};
      setTourProgress(effectiveTour);

      const effectiveCompleted = Boolean(profile?.onboarding_completed || localProfile.onboarding_completed);
      const effectiveMode = profile?.ui_mode ?? localProfile.ui_mode;
      if (effectiveCompleted) {
        setUiMode(getEffectiveUiMode(normalizeUiMode(effectiveMode)));
        setOnboardingUser(null);
        return;
      }

      const [{ count: batchCount }, { count: quoteCount }] = await Promise.all([
        supabase.from('procurement_batches').select('id', { count: 'exact', head: true }),
        supabase.from('supplier_quotes').select('id', { count: 'exact', head: true }),
      ]);
      if (!active) return;

      if ((batchCount ?? 0) > 0 || (quoteCount ?? 0) > 0) {
        mergeLocalProfile(user.id, {
          onboarding_completed: true,
          legacy_mode_notified: false,
        });
        if (!isUserProfilesTableKnownMissing()) {
          const { error: upsertErr } = await supabase.from('user_profiles').upsert(
            {
              user_id: user.id,
              onboarding_completed: true,
              legacy_mode_notified: false,
            },
            { onConflict: 'user_id' }
          );
          if (upsertErr) markUserProfilesUnavailable(upsertErr);
        }
        if (!active) return;
        setUiMode(getEffectiveUiMode());
        if (SHOW_UI_MODE_SWITCHER && !localProfile.legacy_mode_notified) {
          setLegacyNoticeId(user.id);
        }
      } else {
        setOnboardingUser({ id: user.id, metadata: meta });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function dismissLegacyNotice() {
    if (!legacyNoticeId) return;
    const uid = legacyNoticeId;
    setLegacyNoticeId(null);
    mergeLocalProfile(uid, { legacy_mode_notified: true });
    if (!isUserProfilesTableKnownMissing()) {
      const { error } = await createClient()
        .from('user_profiles')
        .update({ legacy_mode_notified: true })
        .eq('user_id', uid);
      if (error) markUserProfilesUnavailable(error);
    }
  }

  useEffect(() => {
    let active = true;
    runWithRetry(() =>
      createClient()
        .from('supplier_quotes')
        .select('*')
        .order('created_at', { ascending: false })
    ).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setNotifError(formatDbError(error));
        return;
      }
      setNotifError(null);
      const rows = (data ?? []) as Quote[];
      setInboxQuotes(rows.filter((q) => q.batch_id === null));
      setWarningQuotes(
        rows.filter(
          (q) =>
            q.batch_id !== null &&
            (missingLabels(q).length > 0 || (q.commercial_risk_flags?.length ?? 0) > 0 || !q.is_reviewed_by_user)
        )
      );
    });
    return () => {
      active = false;
    };
  }, [version, pathname]);

  useEffect(() => {
    setMobileNavOpen(false);
    setNotifOpen(false);
    setAccountOpen(false);
    setModeMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (topActionsRef.current && !topActionsRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
        setAccountOpen(false);
        setModeMenuOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setAccountOpen(false);
        setModeMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const openDrawer = useCallback(
    (o?: { quote?: Quote; batchId?: string | null; focusField?: string | null; focusReviewQueue?: boolean }) =>
      setDrawer({ open: true, ...o }),
    []
  );

  async function switchUiMode(nextMode: UiMode) {
    setModeMenuOpen(false);
    setUiMode(nextMode);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      mergeLocalProfile(user.id, { ui_mode: nextMode, onboarding_completed: true });
      if (!isUserProfilesTableKnownMissing()) {
        const { error } = await supabase
          .from('user_profiles')
          .upsert({ user_id: user.id, ui_mode: nextMode, onboarding_completed: true }, { onConflict: 'user_id' });
        if (error) markUserProfilesUnavailable(error);
      }
    }
    setSavedToast(`Đã chuyển sang ${UI_MODE_META[nextMode].label.toLowerCase()}.`);
    setTimeout(() => setSavedToast(null), 2600);
  }

  async function logout() {
    await createClient().auth.signOut();
    router.replace('/');
    router.refresh();
  }

  const totalAlerts = inboxQuotes.length + warningQuotes.length;
  const showQuickQuoteBtn =
    pathname !== '/dashboard' && pathname !== '/cong-viec' && pathname !== '/hop-cho';

  const crumb = pathname.startsWith('/hop-cho')
    ? 'Báo giá chờ'
    : pathname.startsWith('/quyet-toan')
      ? 'Quyết toán'
      : pathname.startsWith('/cong-viec') || pathname.startsWith('/batches')
        ? pathname.startsWith('/batches')
          ? 'Chi tiết đợt nhập'
          : 'Đợt nhập'
        : pathname.startsWith('/settings')
          ? 'Tài khoản và cài đặt'
          : 'Tổng quan';

  const links = [
    {
      href: '/dashboard',
      label: 'Tổng quan',
      icon: LayoutDashboard,
      active: pathname === '/dashboard',
      badge: 0,
    },
    {
      href: '/cong-viec',
      label: 'Đợt nhập',
      icon: Briefcase,
      active:
        pathname.startsWith('/cong-viec') ||
        pathname.startsWith('/batches') ||
        pathname.startsWith('/hop-cho'),
      badge: inboxQuotes.length,
    },
    {
      href: '/quyet-toan',
      label: 'Quyết toán',
      icon: Receipt,
      active: pathname.startsWith('/quyet-toan'),
      badge: 0,
    },
  ];

  const navContent = (
    <>
      <div className="mb-6 flex items-center justify-between px-1 pt-1">
        <Link href="/dashboard" className="inline-block rounded-lg">
          <Image
            src={IMAGES.brand.logoNgang.src}
            alt={IMAGES.brand.logoNgang.alt}
            width={IMAGES.brand.logoNgang.width}
            height={IMAGES.brand.logoNgang.height}
            priority
            quality={80}
            className="h-8 w-auto"
          />
        </Link>
        <button
          type="button"
          aria-label="Đóng menu"
          onClick={() => setMobileNavOpen(false)}
          className="rounded-lg p-1.5 text-[#475569] hover:bg-[#ECF3FE] hover:text-[#0B47CF] md:hidden"
        >
          <X size={18} />
        </button>
      </div>

      <nav className="flex-1 space-y-1.5" aria-label="Điều hướng chính">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            onClick={() => setMobileNavOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-[12px] px-3 py-2 text-sm transition-colors duration-150 ${
              l.active
                ? 'bg-[#ECF3FE] font-bold text-[#0B47CF]'
                : 'font-medium text-[#475569] hover:bg-[#F5F8FE] hover:text-[#0B1321]'
            }`}
          >
            <l.icon size={18} className={l.active ? 'text-[#0B47CF]' : 'text-[#64748B]'} />
            <span className="flex-1">{l.label}</span>
            {l.badge > 0 && (
              <span className="num rounded-full bg-[#FFF4DB] px-2 py-0.5 text-[11px] font-bold text-[#8A5A00]">
                {l.badge}
              </span>
            )}
          </Link>
        ))}
      </nav>

      <div className="mt-auto space-y-3 border-t border-[#DCE6F5] pt-4">
        <div className="rounded-[14px] border border-[#DCE6F5] bg-[#F5F8FE] p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0B47CF] text-xs font-bold text-white">
              {userInitial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-[#0B1321]" title={greetingName}>
                {greetingName}
              </div>
              <div className="text-[11px] font-medium text-[#475569]">Không gian chủ shop</div>
            </div>
          </div>
          {SHOW_UI_MODE_SWITCHER && (
            <Link
              href="/settings?tab=account"
              onClick={() => setMobileNavOpen(false)}
              className={`mt-2.5 flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${UI_MODE_META[effectiveUiMode].badgeCls}`}
            >
              <span>{UI_MODE_META[effectiveUiMode].label}</span>
              <span className="text-[10px] font-semibold opacity-75">Đổi</span>
            </Link>
          )}
        </div>
      </div>
    </>
  );

  const reopenOnboarding = useCallback(() => {
    createClient()
      .auth.getUser()
      .then(({ data: { user } }) => {
        if (!user) return;
        setOnboardingUser({
          id: user.id,
          metadata: (user.user_metadata ?? null) as Record<string, unknown> | null,
        });
      });
  }, []);

  const resetGuidedTours = useCallback(async () => {
    setTourProgress({});
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    setTourUserId(user.id);
    mergeLocalProfile(user.id, { tour_progress: {} });
    if (!isUserProfilesTableKnownMissing()) {
      const { error } = await supabase
        .from('user_profiles')
        .upsert({ user_id: user.id, tour_progress: {} }, { onConflict: 'user_id' });
      if (error) markUserProfilesUnavailable(error);
    }
  }, []);

  return (
    <DrawerCtx.Provider
      value={{
        openDrawer,
        version,
        shopLabel: greetingName,
        uiMode: effectiveUiMode,
        setUiMode,
        reopenOnboarding,
        resetGuidedTours,
      }}
    >
      <div className="flex min-h-screen bg-[#F5F8FE]">
        {/* Sticky Light Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-[#DCE6F5] bg-white p-4 md:sticky md:top-0 md:flex md:h-screen">
          {navContent}
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div
              className="fixed inset-0 bg-[#0B1321]/40"
              onClick={() => setMobileNavOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col border-r border-[#DCE6F5] bg-white p-4 shadow-drawer">
              {navContent}
            </aside>
          </div>
        )}

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[#DCE6F5] bg-white px-4 md:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                aria-label="Mở menu điều hướng"
                onClick={() => setMobileNavOpen(true)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#DCE6F5] bg-white text-[#0B1321] hover:bg-[#ECF3FE] hover:text-[#0B47CF] md:hidden"
              >
                <Menu size={18} />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-sm text-[#64748B]">
                <Link
                  href="/"
                  className="hidden items-center gap-2 rounded-md font-semibold text-[#475569] transition-colors hover:text-[#0B47CF] sm:inline-flex"
                  title="Về trang chủ QuoteWise"
                >
                  <Image
                    src={IMAGES.brand.icon.src}
                    alt={IMAGES.brand.icon.alt}
                    width={IMAGES.brand.icon.width}
                    height={IMAGES.brand.icon.height}
                    quality={80}
                    className="h-6 w-6 shrink-0 rounded-md object-contain"
                  />
                  <span>QuoteWise</span>
                </Link>
                <span className="hidden sm:inline">/</span>
                <span className="truncate font-bold text-[#0B1321]">{crumb}</span>
              </div>
            </div>

            <div ref={topActionsRef} className="relative flex shrink-0 items-center gap-2 sm:gap-2.5">
              {/* Persistent Active UI Mode Pill + Quick Switcher */}
              {SHOW_UI_MODE_SWITCHER && (
                <button
                  type="button"
                  aria-label={`Đổi chế độ giao diện (hiện tại: ${UI_MODE_META[effectiveUiMode].shortLabel})`}
                  aria-expanded={modeMenuOpen}
                  onClick={() => {
                    setModeMenuOpen((v) => !v);
                    setNotifOpen(false);
                    setAccountOpen(false);
                  }}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition-colors sm:px-3 ${UI_MODE_META[effectiveUiMode].badgeCls}`}
                >
                  {effectiveUiMode === 'advanced' ? (
                    <Layers size={13} className="shrink-0" />
                  ) : effectiveUiMode === 'full' ? (
                    <Sparkles size={13} className="shrink-0" />
                  ) : (
                    <SlidersHorizontal size={13} className="shrink-0" />
                  )}
                  <span className="hidden md:inline">{UI_MODE_META[effectiveUiMode].label}</span>
                  <span className="md:hidden">{UI_MODE_META[effectiveUiMode].shortLabel}</span>
                  <ChevronDown size={12} className="shrink-0 opacity-70" />
                </button>
              )}

              {showQuickQuoteBtn && (
                <button
                  type="button"
                  className="btn-primary px-3 text-xs sm:px-4 sm:text-sm"
                  onClick={() => openDrawer()}
                >
                  <Plus size={16} />
                  <span className="hidden whitespace-nowrap sm:inline">Lưu báo giá mới</span>
                  <span className="whitespace-nowrap sm:hidden">Báo giá mới</span>
                </button>
              )}

              {/* Quick UI Mode Popover */}
              {SHOW_UI_MODE_SWITCHER && modeMenuOpen && (
                <div className="absolute right-0 top-12 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-[18px] border border-[#DCE6F5] bg-white p-2.5 shadow-drawer">
                  <div className="border-b border-[#EDF2FA] px-2 pb-2 text-xs font-bold text-[#0B1321]">
                    Chế độ giao diện làm việc
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {(['basic', 'full', 'advanced'] as const).map((mKey) => {
                      const meta = UI_MODE_META[mKey];
                      const active = effectiveUiMode === mKey;
                      return (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => switchUiMode(mKey)}
                          className={`flex w-full items-start justify-between gap-2 rounded-[12px] border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#0B47CF] bg-[#ECF3FE]'
                              : 'border-[#DCE6F5] bg-white hover:bg-[#F8FAFE]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#0B1321]">
                              {meta.label.replace('Chế độ: ', 'Chế độ ')}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#475569]">{meta.desc}</div>
                          </div>
                          {active && <Check size={14} className="mt-0.5 shrink-0 text-[#0B47CF]" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 border-t border-[#EDF2FA] pt-2 text-right">
                    <Link
                      href="/settings?tab=account"
                      onClick={() => setModeMenuOpen(false)}
                      className="text-[11px] font-semibold text-[#0B47CF] hover:underline"
                    >
                      Mở cài đặt tài khoản →
                    </Link>
                  </div>
                </div>
              )}

              {/* Notification Bell */}
              <button
                type="button"
                data-tour="nav-notifications"
                aria-label="Thông báo"
                aria-expanded={notifOpen}
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setAccountOpen(false);
                }}
                className={`relative inline-flex h-10 w-10 items-center justify-center rounded-[12px] border transition-colors ${
                  notifOpen
                    ? 'border-[#0B47CF] bg-[#ECF3FE] text-[#0B47CF]'
                    : 'border-[#DCE6F5] bg-white text-[#475569] hover:border-[#6BA3F5] hover:bg-[#F5F8FE] hover:text-[#0B47CF]'
                }`}
              >
                <Bell size={18} />
                {totalAlerts > 0 && (
                  <span className="num absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#0B47CF] px-1 text-[10px] font-bold text-white shadow-sm">
                    {totalAlerts > 99 ? '99+' : totalAlerts}
                  </span>
                )}
              </button>

              {/* Account Icon & Dropdown */}
              <button
                type="button"
                aria-label="Menu tài khoản và cài đặt"
                aria-expanded={accountOpen}
                onClick={() => {
                  setAccountOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className={`inline-flex h-10 items-center gap-2 rounded-[12px] border px-2.5 transition-colors sm:px-3 ${
                  accountOpen
                    ? 'border-[#0B47CF] bg-[#ECF3FE] text-[#0B47CF]'
                    : 'border-[#DCE6F5] bg-white text-[#0B1321] hover:border-[#6BA3F5] hover:bg-[#F5F8FE]'
                }`}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0B47CF] text-[11px] font-bold text-white">
                  {userInitial}
                </span>
                <span className="hidden max-w-[140px] truncate text-xs font-bold sm:inline">{greetingName}</span>
                <ChevronDown size={14} className="text-[#64748B]" />
              </button>

              {/* Notifications Popover */}
              {notifOpen && (
                <div className="absolute right-0 top-12 z-40 w-[320px] max-w-[calc(100vw-2rem)] rounded-[18px] border border-[#DCE6F5] bg-white p-4 shadow-drawer">
                  <div className="flex items-center justify-between border-b border-[#EDF2FA] pb-2.5">
                    <div className="text-sm font-bold text-[#0B1321]">Thông báo</div>
                    {totalAlerts > 0 && (
                      <Link
                        href="/cong-viec?tab=inbox"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs font-semibold text-[#0B47CF] hover:underline"
                      >
                        Mở báo giá chờ
                      </Link>
                    )}
                  </div>

                  <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
                    {notifError ? (
                      <div className="rounded-[12px] bg-[#FDECEE] p-3 text-xs font-medium text-[#A4202E]">
                        {notifError}
                      </div>
                    ) : totalAlerts === 0 ? (
                      <div className="flex h-20 items-center justify-center rounded-[12px] bg-[#F8FAFE]">
                        <Bell size={20} className="text-[#CBD5E1]" aria-hidden="true" />
                      </div>
                    ) : (
                      <>
                        {inboxQuotes.map((q) => (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              openDrawer({ quote: q });
                            }}
                            className="flex w-full items-start gap-2.5 rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] p-2.5 text-left transition-colors hover:border-[#6BA3F5] hover:bg-[#ECF3FE]"
                          >
                            <Inbox size={15} className="mt-0.5 shrink-0 text-[#0B47CF]" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-bold text-[#0B1321]">{q.supplier_name}</span>
                                <span className="shrink-0 rounded-full bg-[#ECF3FE] px-2 py-0.5 text-[10px] font-bold text-[#0B47CF]">
                                  Hộp chờ
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-[#475569]">
                                {q.quoted_item_name ?? 'Chưa rõ mặt hàng'}
                                {q.unit_price !== null ? ` · ${formatVND(q.unit_price)}` : ''}
                              </div>
                            </div>
                          </button>
                        ))}

                        {warningQuotes.map((q) => (
                          <button
                            key={`warn-${q.id}`}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              openDrawer({ quote: q });
                            }}
                            className="flex w-full items-start gap-2.5 rounded-[12px] border border-[#F5D693] bg-[#FFF8E8] p-2.5 text-left transition-colors hover:bg-[#FFF4DB]"
                          >
                            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[#F5A623]" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold text-[#0B1321]">{q.supplier_name}</div>
                              <div className="mt-0.5 text-[11px] text-[#8A5A00]">
                                {missingLabels(q)[0] ?? 'Cần rà soát lại điều khoản báo giá'}
                              </div>
                            </div>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Account Popover */}
              {accountOpen && (
                <div className="absolute right-0 top-12 z-40 w-64 rounded-[20px] border border-[#DCE6F5] bg-white p-2 shadow-drawer">
                  <div className="flex items-center gap-2.5 rounded-[12px] bg-[#F5F8FE] px-3 py-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0B47CF] text-xs font-bold text-white">
                      {userInitial}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-[#0B1321]">{greetingName}</div>
                      <div className="flex items-center gap-1 text-[11px] text-[#475569]">
                        <Store size={11} /> Tài khoản cửa hàng
                      </div>
                    </div>
                  </div>

                  <div className="mt-1.5 space-y-1">
                    <Link
                      href="/settings?tab=account"
                      onClick={() => setAccountOpen(false)}
                      className="flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-xs font-semibold text-[#0B1321] transition-colors hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
                    >
                      <UserCog size={15} className="text-[#0B47CF]" />
                      Cài đặt tài khoản
                    </Link>
                  </div>

                  <div className="mt-1.5 border-t border-[#DCE6F5] pt-1.5">
                    <button
                      type="button"
                      onClick={logout}
                      className="flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-xs font-semibold text-[#A4202E] transition-colors hover:bg-[#FDECEE]"
                    >
                      <LogOut size={15} />
                      Đăng xuất
                    </button>
                  </div>
                </div>
              )}
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {SHOW_UI_MODE_SWITCHER && legacyNoticeId && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#BFD7FB] bg-[#ECF3FE] px-4 py-3 text-xs text-[#0B1321] sm:text-sm">
                <span>
                  Tài khoản của bạn đang ở chế độ <b>đầy đủ</b>. Bạn có thể đổi sang chế độ cơ bản trong{' '}
                  <Link href="/settings?tab=account" className="font-bold text-[#0B47CF] hover:underline">
                    cài đặt
                  </Link>
                  .
                </span>
                <button
                  type="button"
                  onClick={dismissLegacyNotice}
                  className="btn-ghost bg-white px-3 py-1 text-xs"
                >
                  Đã hiểu
                </button>
              </div>
            )}
            <GuidedTour
              screenKey={resolveTourScreenFromPath(pathname)}
              userId={tourUserId}
              tourProgress={tourProgress}
              onProgressUpdated={setTourProgress}
              paused={
                drawer.open ||
                Boolean(onboardingUser) ||
                notifOpen ||
                accountOpen ||
                modeMenuOpen ||
                mobileNavOpen
              }
            />
            {children}
          </main>
        </div>
      </div>

      {onboardingUser && (
        <OnboardingModal
          userId={onboardingUser.id}
          userMetadata={onboardingUser.metadata}
          onCompleted={(notice) => {
            setUiMode(getEffectiveUiMode());
            setOnboardingUser(null);
            if (notice) {
              setSavedToast(notice);
              setTimeout(() => setSavedToast(null), 4000);
            }
          }}
        />
      )}

      {savedToast && (
        <div
          role="status"
          className="fixed left-1/2 top-20 z-50 flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-full border border-[#86EFAC] bg-[#ECFDF5] px-5 py-2.5 text-xs font-bold text-[#15803D] shadow-drawer sm:text-sm md:left-[calc(50%+8rem)]"
        >
          <CheckCircle2 size={17} className="shrink-0" />
          <span>{savedToast}</span>
        </div>
      )}

      <QuoteExtractionDrawer
        open={drawer.open}
        quote={drawer.quote}
        defaultBatchId={drawer.batchId ?? parseBatchIdFromPathname(pathname)}
        focusField={drawer.focusField}
        focusReviewQueue={drawer.focusReviewQueue}
        onClose={() => setDrawer({ open: false })}
        onSaved={(message) => {
          setDrawer({ open: false });
          setVersion((v) => v + 1);
          if (message) {
            setSavedToast(message);
            setTimeout(() => setSavedToast(null), 3500);
          }
        }}
      />
    </DrawerCtx.Provider>
  );
}
