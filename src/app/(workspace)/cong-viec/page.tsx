'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Briefcase,
  Calculator,
  Calendar,
  CheckCircle2,
  Clock,
  Inbox,
  Layers,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { calculateRequiredQuantity, formatVND } from '@/lib/economics-engine';
import { formatCompactVND, formatShortDateVi } from '@/lib/dashboard-view-model';
import { deleteBatchRecord, deleteQuoteAndSourceFile } from '@/lib/procurement-actions';
import { STARTER_DATA_BUTTON_LABEL } from '@/lib/starter-seed';
import { useSampleDataOffer } from '@/hooks/useSampleDataOffer';
import {
  ADVANCED_MODE_HINT_KEY,
  FULL_MODE_HINT_KEY,
  shouldSuggestAdvancedMode,
  shouldSuggestFullMode,
} from '@/lib/ui-mode-hints';
import {
  SHOW_ADVANCED_TOOLS,
  SHOW_UI_MODE_SWITCHER,
  SHOW_UPGRADE_BANNERS,
  getEffectiveUiMode,
} from '@/lib/feature-flags';
import { animateWorkspaceEnter, useGSAP } from '@/lib/motion';
import type {
  Batch,
  ConsolidatedShipmentItemRecord,
  ConsolidatedShipmentRecord,
  Quote,
} from '@/types/database';
import { useDrawer } from '@/components/layout/DrawerContext';
import BatchFormModal from '@/components/batches/BatchFormModal';
import BasicModeQuickCalculator from '@/components/calculator/BasicModeQuickCalculator';
import ConsolidatedShipmentsPanel from '@/components/batches/ConsolidatedShipmentsPanel';
import BulkSpreadsheetImportModal from '@/components/imports/BulkSpreadsheetImportModal';
import EmptyStateCard from '@/components/ui/EmptyStateCard';
import UnassignedQuotesList, { missingLabels } from '@/components/quotes/UnassignedQuotesList';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import {
  isUserProfilesTableKnownMissing,
  markUserProfilesUnavailable,
  mergeLocalProfile,
  readLocalProfile,
} from '@/lib/local-profile-store';

const MODE_LABEL = {
  starter_test: 'Nhập thử mẫu',
  regular_restock: 'Bổ sung kho',
  campaign_urgent: 'Nhập gấp chạy sale',
};

const STATUS_META = {
  open: {
    label: 'Đang thu thập',
    cls: 'badge-brand',
    icon: Clock,
  },
  negotiating: {
    label: 'Đang đàm phán',
    cls: 'badge-gold',
    icon: MessageSquare,
  },
  selected: {
    label: 'Đã chốt xưởng',
    cls: 'badge-ok',
    icon: CheckCircle2,
  },
  archived: {
    label: 'Đã lưu trữ',
    cls: 'badge bg-[#F5F8FE] text-[#475569]',
    icon: Archive,
  },
} as const;

type WorkSectionTab = 'batches' | 'inbox' | 'calculator' | 'consolidated';
type BatchStatusFilter = 'all' | Batch['status'];
type InboxFilter = 'all' | 'needs_review' | 'ready';

export default function WorkPage() {
  const { openDrawer, version, uiMode: rawUiMode, setUiMode } = useDrawer();
  const uiMode = getEffectiveUiMode(rawUiMode);
  const [activeSection, setActiveSection] = useState<WorkSectionTab>('batches');
  const [statusFilter, setStatusFilter] = useState<BatchStatusFilter>('all');
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [consolidatedShipments, setConsolidatedShipments] = useState<
    ConsolidatedShipmentRecord[]
  >([]);
  const [consolidatedItems, setConsolidatedItems] = useState<
    ConsolidatedShipmentItemRecord[]
  >([]);
  const [dismissedHints, setDismissedHints] = useState<string[]>([]);
  const [hasReconciledDocument, setHasReconciledDocument] = useState(false);
  const [hasPostFinalizeActivity, setHasPostFinalizeActivity] = useState(false);
  const [clickedAdvancedToggle, setClickedAdvancedToggle] = useState(false);
  const [snoozedUpgradeBanner, setSnoozedUpgradeBanner] = useState(false);
  const [snoozedAdvancedBanner, setSnoozedAdvancedBanner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingBatch, setEditingBatch] = useState<Batch | null>(null);
  const [confirmDeleteBatchId, setConfirmDeleteBatchId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const enteredRef = useRef(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (
      t === 'inbox' ||
      t === 'calculator' ||
      t === 'batches' ||
      (t === 'consolidated' && SHOW_ADVANCED_TOOLS)
    ) {
      setActiveSection(t);
    } else if (window.location.hash === '#hop-cho') {
      setActiveSection('inbox');
    }
  }, []);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [b, q, csRes, csiRes, docCountRes, payCountRes, shipCountRes, authRes] = await Promise.all([
      runWithRetry(() => supabase.from('procurement_batches').select('*').order('updated_at', { ascending: false })),
      runWithRetry(() => supabase.from('supplier_quotes').select('*').order('created_at', { ascending: false })),
      runWithRetry(() => supabase.from('consolidated_shipments').select('*').order('created_at', { ascending: false })),
      runWithRetry(() => supabase.from('consolidated_shipment_items').select('*').order('created_at', { ascending: false })),
      supabase.from('documents').select('id', { count: 'exact', head: true }).eq('status', 'reconciled'),
      supabase.from('payments').select('id', { count: 'exact', head: true }),
      supabase.from('shipments').select('id', { count: 'exact', head: true }),
      supabase.auth.getUser(),
    ]);
    if (b.error || q.error) {
      setDbError(formatDbError(b.error ?? q.error));
    } else {
      setDbError(null);
    }
    setBatches((b.data ?? []) as Batch[]);
    setQuotes((q.data ?? []) as Quote[]);
    setConsolidatedShipments((csRes.data ?? []) as ConsolidatedShipmentRecord[]);
    setConsolidatedItems((csiRes.data ?? []) as ConsolidatedShipmentItemRecord[]);
    setHasReconciledDocument((docCountRes.count ?? 0) > 0);
    setHasPostFinalizeActivity(((payCountRes.count ?? 0) + (shipCountRes.count ?? 0)) > 0);
    const uid = authRes.data.user?.id;
    if (uid) {
      const localHints = readLocalProfile(uid).dismissed_hints;
      if (Array.isArray(localHints)) {
        setDismissedHints(localHints);
      }
      if (!isUserProfilesTableKnownMissing()) {
        const { data: prof, error: profErr } = await supabase
          .from('user_profiles')
          .select('dismissed_hints')
          .eq('user_id', uid)
          .maybeSingle();
        if (profErr) {
          markUserProfilesUnavailable(profErr);
        } else if (prof && Array.isArray(prof.dismissed_hints)) {
          setDismissedHints(prof.dismissed_hints as string[]);
        }
      }
    }
    setLoading(false);
  }, []);

  async function tryFullMode() {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      mergeLocalProfile(user.id, { ui_mode: 'full', onboarding_completed: true });
      if (!isUserProfilesTableKnownMissing()) {
        const { error: profErr } = await supabase
          .from('user_profiles')
          .upsert({ user_id: user.id, ui_mode: 'full', onboarding_completed: true }, { onConflict: 'user_id' });
        if (profErr) markUserProfilesUnavailable(profErr);
      }
    }
    setUiMode?.('full');
    setActionMsg('Đã chuyển sang chế độ đầy đủ. Bạn đổi lại được trong cài đặt.');
    setTimeout(() => setActionMsg(null), 3200);
  }

  async function dismissUpgradePromptForever() {
    const nextDismissed = dismissedHints.includes(FULL_MODE_HINT_KEY)
      ? dismissedHints
      : [...dismissedHints, FULL_MODE_HINT_KEY];
    setDismissedHints(nextDismissed);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      mergeLocalProfile(user.id, { dismissed_hints: nextDismissed });
      if (!isUserProfilesTableKnownMissing()) {
        const { error: profErr } = await supabase
          .from('user_profiles')
          .upsert({ user_id: user.id, dismissed_hints: nextDismissed }, { onConflict: 'user_id' });
        if (profErr) markUserProfilesUnavailable(profErr);
      }
    }
  }

  async function tryAdvancedMode() {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      mergeLocalProfile(user.id, { ui_mode: 'advanced', onboarding_completed: true });
      if (!isUserProfilesTableKnownMissing()) {
        const { error: profErr } = await supabase
          .from('user_profiles')
          .upsert({ user_id: user.id, ui_mode: 'advanced', onboarding_completed: true }, { onConflict: 'user_id' });
        if (profErr) markUserProfilesUnavailable(profErr);
      }
    }
    setUiMode?.('advanced');
    setActionMsg('Đã mở chế độ chuyên sâu. Bạn đổi lại được trong cài đặt.');
    setTimeout(() => setActionMsg(null), 3200);
  }

  async function dismissAdvancedHintForever() {
    const nextDismissed = dismissedHints.includes(ADVANCED_MODE_HINT_KEY)
      ? dismissedHints
      : [...dismissedHints, ADVANCED_MODE_HINT_KEY];
    setDismissedHints(nextDismissed);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      mergeLocalProfile(user.id, { dismissed_hints: nextDismissed });
      if (!isUserProfilesTableKnownMissing()) {
        const { error: profErr } = await supabase
          .from('user_profiles')
          .upsert({ user_id: user.id, dismissed_hints: nextDismissed }, { onConflict: 'user_id' });
        if (profErr) markUserProfilesUnavailable(profErr);
      }
    }
  }

  useEffect(() => {
    load();
  }, [load, version]);

  useGSAP(
    () => {
      if (loading || enteredRef.current) return;
      enteredRef.current = true;
      const items = containerRef.current?.querySelectorAll('.qw-enter');
      if (items && items.length > 0) {
        animateWorkspaceEnter(items);
      }
    },
    { scope: containerRef, dependencies: [loading] }
  );

  async function assignQuote(quoteId: string, batchId: string) {
    const { error } = await runWithRetry(() =>
      createClient().from('supplier_quotes').update({ batch_id: batchId }).eq('id', quoteId)
    );
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    setActionMsg('Đã gắn báo giá vào đợt nhập.');
    setTimeout(() => setActionMsg(null), 2800);
    load();
  }

  async function removeInboxQuote(q: Quote) {
    const { error } = await runWithRetry(() =>
      deleteQuoteAndSourceFile(createClient() as never, q, null)
    );
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    setActionMsg(`Đã xóa báo giá của ${q.supplier_name}.`);
    setTimeout(() => setActionMsg(null), 2800);
    load();
  }

  const sampleOffer = useSampleDataOffer({
    hasAnyBatch: batches.length > 0,
    dataLoading: loading,
  });

  async function handleSeedStarterData() {
    setDbError(null);
    const { error } = await sampleOffer.accept();
    if (error) {
      setDbError(error);
    }
  }

  async function removeBatch(batchId: string) {
    const { error } = await runWithRetry(() => deleteBatchRecord(createClient() as never, batchId));
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    setConfirmDeleteBatchId(null);
    setActionMsg('Đã xóa đợt nhập. Báo giá cũ vẫn giữ an toàn ở mục Báo giá chờ.');
    setTimeout(() => setActionMsg(null), 3000);
    load();
  }

  const inboxQuotes = useMemo(() => quotes.filter((q) => q.batch_id === null), [quotes]);

  const inboxCounts = useMemo(() => {
    let needsReview = 0;
    let ready = 0;
    for (const q of inboxQuotes) {
      if (!q.is_reviewed_by_user || missingLabels(q).length > 0) needsReview += 1;
      else ready += 1;
    }
    return { all: inboxQuotes.length, needsReview, ready };
  }, [inboxQuotes]);

  const visibleInboxQuotes = useMemo(() => {
    return inboxQuotes.filter((q) => {
      const needsReview = !q.is_reviewed_by_user || missingLabels(q).length > 0;
      if (inboxFilter === 'needs_review' && !needsReview) return false;
      if (inboxFilter === 'ready' && needsReview) return false;
      return true;
    });
  }, [inboxQuotes, inboxFilter]);

  const filteredBatches = useMemo(() => {
    const kw = searchQuery.trim().toLowerCase();
    return batches.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (kw) {
        const hay = `${b.title} ${b.product_name}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [batches, statusFilter, searchQuery]);

  const showConsolidatedTab = SHOW_ADVANCED_TOOLS;

  useEffect(() => {
    if (!showConsolidatedTab && activeSection === 'consolidated') {
      setActiveSection('batches');
    }
  }, [showConsolidatedTab, activeSection]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="qw-dash-card h-28 animate-pulse bg-[#EEF4FC]" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, idx) => (
            <div key={idx} className="qw-dash-card h-56 animate-pulse bg-[#EEF4FC]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="space-y-6">
      {/* Header + Segmented Workspace Switcher */}
      <header className="qw-enter qw-dash-card relative overflow-hidden p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#0B47CF] via-[#C9A96E] to-transparent opacity-80"
        />

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[24px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#0B1321] sm:text-[28px]">
                Đợt nhập hàng
              </h1>
              {SHOW_UI_MODE_SWITCHER && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    uiMode === 'advanced'
                      ? 'border-[#E8D9B8] bg-[#FBF7EE] text-[#856224]'
                      : uiMode === 'basic'
                        ? 'border-[#CBD5E1] bg-[#F8FAFE] text-[#475569]'
                        : 'border-[#93B8F4] bg-[#ECF3FE] text-[#0B47CF]'
                  }`}
                >
                  {uiMode === 'advanced'
                    ? 'Chế độ chuyên sâu · Mở đủ Gom xưởng & Excel/CSV'
                    : uiMode === 'basic'
                      ? 'Chế độ cơ bản · Tập trung Tính nhanh & Tạo đợt'
                      : 'Chế độ đầy đủ · So sánh cọc, biểu cước & tỷ giá'}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-tour="cv-create-batch"
              className="btn-primary"
              onClick={() => setShowForm(true)}
            >
              <Plus size={16} /> Tạo đợt nhập
            </button>
            <button
              type="button"
              data-tour="cv-add-quote"
              className="btn-ghost"
              onClick={() => openDrawer()}
            >
              <Plus size={16} /> Dán báo giá
            </button>
            {SHOW_ADVANCED_TOOLS && (
              <BulkSpreadsheetImportModal
                mode="bulk_quotes"
                batchId={null}
                onImported={() => {
                  setActionMsg('Đã nhập báo giá từ Excel/CSV vào mục Báo giá chờ.');
                  setTimeout(() => setActionMsg(null), 3000);
                  load();
                }}
              />
            )}
          </div>
        </div>

        {/* Clean Segmented Tabs — 1 focused workspace at a time */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF2FA] pt-4">
          <div
            role="tablist"
            aria-label="Phân mục đợt nhập hàng"
            className="inline-flex flex-wrap gap-1 rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] p-1"
          >
            <button
              type="button"
              role="tab"
              data-tour="cv-tab-batches"
              aria-selected={activeSection === 'batches'}
              onClick={() => setActiveSection('batches')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                activeSection === 'batches'
                  ? 'bg-white text-[#0B47CF] shadow-sm'
                  : 'text-[#475569] hover:text-[#0B1321]'
              }`}
            >
              <Briefcase size={14} />
              <span>Danh sách đợt ({batches.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              data-tour="cv-tab-inbox"
              aria-selected={activeSection === 'inbox'}
              onClick={() => setActiveSection('inbox')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                activeSection === 'inbox'
                  ? 'bg-white text-[#0B47CF] shadow-sm'
                  : 'text-[#475569] hover:text-[#0B1321]'
              }`}
            >
              <Inbox size={14} />
              <span>Báo giá chờ</span>
              {inboxQuotes.length > 0 && (
                <span className="num rounded-full bg-[#FFF4DB] px-1.5 py-0.5 text-[10px] font-bold text-[#8A5A00]">
                  {inboxQuotes.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              data-tour="cv-quick-calc"
              aria-selected={activeSection === 'calculator'}
              onClick={() => setActiveSection('calculator')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                activeSection === 'calculator'
                  ? 'bg-white text-[#0B47CF] shadow-sm'
                  : 'text-[#475569] hover:text-[#0B1321]'
              }`}
            >
              <Calculator size={14} />
              <span>Tính nhanh trần giá vốn</span>
            </button>
            {showConsolidatedTab && (
              <button
                type="button"
                role="tab"
                data-tour="cv-tab-consolidated"
                aria-selected={activeSection === 'consolidated'}
                onClick={() => setActiveSection('consolidated')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                  activeSection === 'consolidated'
                    ? 'bg-white text-[#0B47CF] shadow-sm'
                    : 'text-[#475569] hover:text-[#0B1321]'
                }`}
              >
                <Layers size={14} />
                <span>Gom nhiều xưởng ({consolidatedShipments.length})</span>
              </button>
            )}
            {SHOW_UI_MODE_SWITCHER && uiMode === 'basic' && (
              <button
                type="button"
                onClick={tryFullMode}
                className="text-xs font-semibold text-[#0B47CF] hover:underline"
              >
                Mở chế độ Đầy đủ →
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Progressive Mode Hints */}
      {SHOW_UPGRADE_BANNERS &&
        !snoozedUpgradeBanner &&
        shouldSuggestFullMode({
          uiMode,
          batchCount: batches.length,
          maxQuotesInAnyBatch: batches.reduce(
            (max, b) => Math.max(max, quotes.filter((q) => q.batch_id === b.id).length),
            0
          ),
          hasForeignCurrencyQuote: quotes.some((q) => q.currency && q.currency !== 'VND'),
          clickedAdvancedToggle,
          dismissedHints,
        }) && (
          <div className="qw-enter flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#BFD7FB] bg-[#ECF3FE] px-4 py-3 text-xs text-[#0B1321] sm:text-sm">
            <div className="flex items-start gap-2">
              <Sparkles size={16} className="mt-0.5 shrink-0 text-[#0B47CF]" />
              <span>
                Bạn có nhiều báo giá hoặc ngoại tệ. Muốn bật chế độ <b>đầy đủ</b> để so sánh chi tiết hơn không?
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={tryFullMode} className="btn-primary min-h-[34px] px-3 py-1 text-xs">
                Thử
              </button>
              <button
                type="button"
                onClick={() => setSnoozedUpgradeBanner(true)}
                className="btn-ghost min-h-[34px] bg-white px-3 py-1 text-xs"
              >
                Để sau
              </button>
              <button
                type="button"
                onClick={dismissUpgradePromptForever}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[#475569] hover:bg-white"
              >
                Đừng hỏi nữa
              </button>
            </div>
          </div>
        )}

      {SHOW_UPGRADE_BANNERS &&
        !snoozedAdvancedBanner &&
        shouldSuggestAdvancedMode({
          currentMode: uiMode,
          hasReconciledDocument,
          hasPostFinalizeActivity,
          multiBatchCount: batches.length,
          dismissedHints,
        }) && (
          <div className="qw-enter flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#15803D]/30 bg-[#E6F6EC] px-4 py-3 text-xs text-[#0B1321] sm:text-sm">
            <div className="flex items-start gap-2">
              <Sparkles size={16} className="mt-0.5 shrink-0 text-[#15803D]" />
              <span>
                Muốn bật chế độ <b>chuyên sâu</b> để ghép nhiều xưởng và xem dòng tiền theo lô không?
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={tryAdvancedMode} className="btn-primary min-h-[34px] px-3 py-1 text-xs">
                Thử
              </button>
              <button
                type="button"
                onClick={() => setSnoozedAdvancedBanner(true)}
                className="btn-ghost min-h-[34px] bg-white px-3 py-1 text-xs"
              >
                Để sau
              </button>
              <button
                type="button"
                onClick={dismissAdvancedHintForever}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[#475569] hover:bg-white"
              >
                Đừng hỏi nữa
              </button>
            </div>
          </div>
        )}

      {dbError && (
        <div
          role="alert"
          className="qw-dash-card flex flex-wrap items-center justify-between gap-3 border-[#F5C2C7] bg-[#FDECEE] p-4 text-xs font-semibold text-[#A4202E] sm:text-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <span>{dbError}</span>
          </div>
          <button type="button" className="btn-ghost min-h-[36px] bg-white px-3 py-1.5 text-xs" onClick={load}>
            <RefreshCw size={14} /> Thử tải lại
          </button>
        </div>
      )}

      {actionMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[14px] border border-[#86EFAC] bg-[#E6F6EC] px-4 py-3 text-xs font-bold text-[#126B33] sm:text-sm"
        >
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* TAB 1: Batches List */}
      {activeSection === 'batches' && (
        <section data-tour="cv-batch-area" className="qw-enter space-y-4">
          {batches.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'all', label: 'Tất cả' },
                    { key: 'open', label: 'Đang thu thập' },
                    { key: 'negotiating', label: 'Đang đàm phán' },
                    { key: 'selected', label: 'Đã chốt xưởng' },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setStatusFilter(pill.key)}
                    className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      statusFilter === pill.key
                        ? 'bg-[#0B47CF] text-white'
                        : 'border border-[#DCE6F5] bg-white text-[#475569] hover:border-[#6BA3F5] hover:text-[#0B47CF]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              {batches.length >= 3 && (
                <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                  <Search
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]"
                  />
                  <input
                    type="search"
                    className="input h-[38px] pl-9 text-xs"
                    placeholder="Tìm tên đợt hoặc mặt hàng..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {batches.length === 0 ? (
            <EmptyStateCard
              title="Chưa có đợt nhập hàng nào"
              description={
                sampleOffer.visible
                  ? 'Tạo đợt nhập mới của bạn hoặc trải nghiệm ngay với bộ 3 báo giá so sánh sẵn.'
                  : 'Mở đợt nhập đầu tiên để bắt đầu nhập báo giá và so sánh giá vốn thực tế.'
              }
              primaryLabel={sampleOffer.visible ? 'Tạo đợt nhập' : 'Mở đợt nhập'}
              onPrimaryAction={() => setShowForm(true)}
              secondaryLabel={sampleOffer.visible ? STARTER_DATA_BUTTON_LABEL : undefined}
              onSecondaryAction={sampleOffer.visible ? handleSeedStarterData : undefined}
              secondaryLoading={sampleOffer.accepting}
            />
          ) : filteredBatches.length === 0 ? (
            <div className="qw-dash-card py-10 text-center">
              <p className="text-sm font-semibold text-[#0B1321]">
                Không tìm thấy đợt nhập khớp bộ lọc.
              </p>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setSearchQuery('');
                }}
                className="btn-ghost mt-3 text-xs"
              >
                Xem tất cả đợt nhập
              </button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredBatches.map((b) => {
                const required = calculateRequiredQuantity(b.target_quantity, b.usable_inventory);
                const quoteCount = quotes.filter((q) => q.batch_id === b.id).length;
                const status = STATUS_META[b.status];
                const StatusIcon = status.icon;

                return (
                  <article
                    key={b.id}
                    className="qw-dash-card-interactive flex flex-col justify-between p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-md bg-[#F5F8FE] px-2 py-0.5 text-[11px] font-semibold text-[#475569]">
                          {MODE_LABEL[b.procurement_mode]}
                        </span>
                        <span className={`${status.cls} text-[11px]`}>
                          <StatusIcon size={12} />
                          {status.label}
                        </span>
                      </div>

                      <Link href={`/batches/${b.id}`} className="group mt-3 block">
                        <h2 className="truncate text-base font-bold text-[#0B1321] group-hover:text-[#0B47CF]">
                          {b.title}
                        </h2>
                        <p className="mt-0.5 truncate text-xs text-[#475569]">{b.product_name}</p>
                      </Link>

                      <div className="mt-4 grid grid-cols-2 gap-2 rounded-[12px] bg-[#F8FAFE] p-3 text-xs">
                        <div>
                          <div className="text-[11px] text-[#64748B]">Cần nhập</div>
                          <div className="num mt-0.5 text-sm text-[#0B1321]">
                            {required.toLocaleString('vi-VN')} {b.unit_label}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#64748B]">Trần chuyển hôm nay</div>
                          <div
                            className="num mt-0.5 text-sm text-[#0B1321]"
                            title={b.max_deposit_budget !== null ? formatVND(b.max_deposit_budget) : undefined}
                          >
                            {b.max_deposit_budget !== null
                              ? formatCompactVND(b.max_deposit_budget)
                              : 'Chưa đặt'}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 space-y-3 border-t border-[#E7EEF9] pt-3.5">
                      <div className="flex items-center justify-between text-xs text-[#475569]">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar size={13} className="text-[#64748B]" />
                          {formatShortDateVi(b.required_delivery_date)}
                        </span>
                        <Link
                          href={`/batches/${b.id}`}
                          className="inline-flex items-center gap-1 font-bold text-[#0B47CF] hover:underline"
                        >
                          <span className="num">{quoteCount}</span> báo giá · Mở <ArrowRight size={13} />
                        </Link>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setEditingBatch(b)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#475569] transition-colors hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
                        >
                          <Pencil size={12} /> Sửa
                        </button>

                        {confirmDeleteBatchId === b.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => removeBatch(b.id)}
                              className="rounded-lg bg-[#A4202E] px-2.5 py-1 text-xs font-bold text-white hover:opacity-90"
                            >
                              Xác nhận xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBatchId(null)}
                              className="rounded-lg px-2 py-1 text-xs font-semibold text-[#475569] hover:bg-[#F5F8FE]"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBatchId(b.id)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#64748B] transition-colors hover:bg-[#FDECEE] hover:text-[#A4202E]"
                          >
                            <Trash2 size={12} /> Xóa
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: Unassigned Quotes (Báo giá chờ) */}
      {activeSection === 'inbox' && (
        <section className="qw-enter space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {inboxQuotes.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `Tất cả (${inboxCounts.all})` },
                    { id: 'needs_review', label: `Cần rà soát (${inboxCounts.needsReview})` },
                    { id: 'ready', label: `Sẵn sàng gắn (${inboxCounts.ready})` },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setInboxFilter(pill.id)}
                    className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      inboxFilter === pill.id
                        ? 'bg-[#0B47CF] text-white'
                        : 'border border-[#DCE6F5] bg-white text-[#475569] hover:border-[#6BA3F5] hover:text-[#0B47CF]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            ) : (
              <div />
            )}

            <BulkSpreadsheetImportModal
              mode="bulk_quotes"
              batchId={null}
              onImported={() => {
                setActionMsg('Đã nhập báo giá từ Excel/CSV vào mục Báo giá chờ.');
                setTimeout(() => setActionMsg(null), 3000);
                load();
              }}
            />
          </div>

          {inboxQuotes.length === 0 ? (
            <section className="qw-dash-card flex flex-col items-center justify-center px-6 py-12 text-center">
              <svg
                width="64"
                height="54"
                viewBox="0 0 64 54"
                fill="none"
                aria-hidden="true"
                className="mb-4"
              >
                <rect
                  x="8"
                  y="10"
                  width="48"
                  height="36"
                  rx="10"
                  fill="#F8FAFE"
                  stroke="#BFD4F5"
                  strokeWidth="1.5"
                />
                <path
                  d="M8 28H22L26 34H38L42 28H56"
                  stroke="#0B47CF"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <path
                  d="M32 6V21M32 21L26.5 15.5M32 21L37.5 15.5"
                  stroke="#C9A96E"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <h2 className="text-base font-bold text-[#0B1321]">Chưa có báo giá chờ gắn đợt</h2>
            </section>
          ) : visibleInboxQuotes.length === 0 ? (
            <div className="qw-dash-card py-10 text-center">
              <p className="text-sm font-semibold text-[#0B1321]">Không có báo giá trong bộ lọc này.</p>
              <button
                type="button"
                onClick={() => setInboxFilter('all')}
                className="btn-ghost mt-3 text-xs"
              >
                Xem tất cả báo giá chờ
              </button>
            </div>
          ) : (
            <UnassignedQuotesList
              quotes={visibleInboxQuotes}
              batches={batches}
              onAssign={assignQuote}
              onReview={(q) => openDrawer({ quote: q })}
              onDelete={removeInboxQuote}
            />
          )}
        </section>
      )}

      {/* TAB 3: Quick Calculator (dedicated focused space) */}
      {activeSection === 'calculator' && (
        <section className="qw-enter">
          <BasicModeQuickCalculator onAdvancedOpened={() => setClickedAdvancedToggle(true)} />
        </section>
      )}

      {/* TAB 4: Consolidated Shipments (dedicated focused space) */}
      {showConsolidatedTab && activeSection === 'consolidated' && (
        <section className="qw-enter">
          <ConsolidatedShipmentsPanel
            batches={batches}
            quotes={quotes}
            shipments={consolidatedShipments}
            items={consolidatedItems}
            onChanged={load}
          />
        </section>
      )}

      {(showForm || editingBatch) && (
        <BatchFormModal
          batch={editingBatch ?? undefined}
          onClose={() => {
            setShowForm(false);
            setEditingBatch(null);
          }}
          onCreated={() => {
            const wasEditing = Boolean(editingBatch);
            setShowForm(false);
            setEditingBatch(null);
            setActionMsg(wasEditing ? 'Đã cập nhật đợt nhập hàng.' : 'Đã tạo đợt nhập hàng mới.');
            setTimeout(() => setActionMsg(null), 2600);
            load();
          }}
        />
      )}
    </div>
  );
}
