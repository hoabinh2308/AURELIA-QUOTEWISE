'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { deleteQuoteAndSourceFile } from '@/lib/procurement-actions';
import type { Batch, Quote } from '@/types/database';
import { useDrawer } from '@/components/layout/DrawerContext';
import BulkSpreadsheetImportModal from '@/components/imports/BulkSpreadsheetImportModal';
import UnassignedQuotesList, { missingLabels } from '@/components/quotes/UnassignedQuotesList';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';

type InboxFilter = 'all' | 'needs_review' | 'ready';

const REDIRECT_TO_WORK_INBOX_TAB = true;

export default function HopChoPage() {
  const router = useRouter();
  const { openDrawer, version } = useDrawer();
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [qRes, bRes] = await Promise.all([
      runWithRetry(() =>
        supabase
          .from('supplier_quotes')
          .select('*')
          .is('batch_id', null)
          .order('created_at', { ascending: false })
      ),
      runWithRetry(() =>
        supabase
          .from('procurement_batches')
          .select('*')
          .order('updated_at', { ascending: false })
      ),
    ]);
    if (qRes.error || bRes.error) {
      setDbError(formatDbError(qRes.error ?? bRes.error));
    } else {
      setDbError(null);
    }
    setQuotes((qRes.data ?? []) as Quote[]);
    setBatches((bRes.data ?? []) as Batch[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (REDIRECT_TO_WORK_INBOX_TAB) {
      router.replace('/cong-viec?tab=inbox');
      return;
    }
    load();
  }, [load, router, version]);

  async function assignQuote(quoteId: string, batchId: string) {
    const { error } = await runWithRetry(() =>
      createClient().from('supplier_quotes').update({ batch_id: batchId }).eq('id', quoteId)
    );
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    setMsg('Đã gắn báo giá vào đợt nhập.');
    setTimeout(() => setMsg(null), 3000);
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
    setMsg(`Đã xóa báo giá của ${q.supplier_name}.`);
    setTimeout(() => setMsg(null), 3000);
    load();
  }

  const counts = useMemo(() => {
    let needsReview = 0;
    let ready = 0;
    for (const q of quotes) {
      if (!q.is_reviewed_by_user || missingLabels(q).length > 0) needsReview += 1;
      else ready += 1;
    }
    return { all: quotes.length, needsReview, ready };
  }, [quotes]);

  const visibleQuotes = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return quotes.filter((q) => {
      const needsReview = !q.is_reviewed_by_user || missingLabels(q).length > 0;
      if (filter === 'needs_review' && !needsReview) return false;
      if (filter === 'ready' && needsReview) return false;
      if (kw) {
        const hay = `${q.supplier_name} ${q.quoted_item_name ?? ''} ${q.user_notes ?? ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [quotes, filter, query]);

  if (REDIRECT_TO_WORK_INBOX_TAB || loading) {
    return (
      <div className="space-y-5">
        <div className="qw-dash-card h-24 animate-pulse bg-[#EEF4FC]" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, idx) => (
            <div key={idx} className="qw-dash-card h-52 animate-pulse bg-[#EEF4FC]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Clean Header */}
      <header className="qw-dash-card relative overflow-hidden p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#0B47CF] via-[#C9A96E] to-transparent opacity-80"
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-[24px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#0B1321] sm:text-[28px]">
              Hộp chờ báo giá
            </h1>
            <p className="mt-1 text-sm text-[#475569]">
              Rà nhanh điều khoản bị thiếu rồi gắn từng báo giá vào đợt nhập phù hợp.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <BulkSpreadsheetImportModal
              mode="bulk_quotes"
              batchId={null}
              onImported={() => {
                setMsg('Đã nhập báo giá từ tệp Excel/CSV vào hộp chờ.');
                load();
              }}
            />
            <button
              type="button"
              onClick={() => openDrawer({ batchId: null })}
              className="btn-primary text-xs sm:text-sm"
            >
              <Plus size={16} /> Dán báo giá mới
            </button>
          </div>
        </div>

        {/* Smart Filter Bar */}
        {quotes.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF2FA] pt-4">
            <div
              role="tablist"
              aria-label="Lọc báo giá trong hộp chờ"
              className="inline-flex rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] p-1"
            >
              {(
                [
                  { id: 'all', label: `Tất cả (${counts.all})` },
                  { id: 'needs_review', label: `Cần rà soát (${counts.needsReview})` },
                  { id: 'ready', label: `Sẵn sàng (${counts.ready})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[34px] rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                    filter === tab.id
                      ? 'bg-white text-[#0B47CF] shadow-sm'
                      : 'text-[#475569] hover:text-[#0B1321]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {quotes.length >= 3 && (
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]"
                />
                <input
                  type="search"
                  className="input h-[40px] pl-9 text-xs"
                  placeholder="Tìm xưởng hoặc mặt hàng..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
          </div>
        )}
      </header>

      {dbError && (
        <div
          role="alert"
          className="qw-dash-card flex flex-wrap items-center justify-between gap-3 border-[#F5C2C7] bg-[#FDECEE] p-4 text-xs font-semibold text-[#A4202E]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>{dbError}</span>
          </div>
          <button type="button" onClick={load} className="btn-ghost bg-white px-3 py-1.5 text-xs">
            <RefreshCw size={14} /> Thử tải lại
          </button>
        </div>
      )}

      {msg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[14px] border border-[#86EFAC] bg-[#E6F6EC] px-4 py-3 text-xs font-semibold text-[#126B33]"
        >
          <CheckCircle2 size={16} />
          <span>{msg}</span>
        </div>
      )}

      {quotes.length === 0 ? (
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
          <h2 className="text-base font-bold text-[#0B1321]">Hộp chờ đang gọn sạch</h2>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-[#475569]">
            Khi nhận tin nhắn Zalo, ảnh hay tệp báo giá từ xưởng, dán vào đây để AI bóc tách phí ẩn
            trước khi gắn vào đợt nhập.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => openDrawer({ batchId: null })}
              className="btn-primary"
            >
              <Plus size={16} /> Dán báo giá thật của bạn
            </button>
            <Link href="/cong-viec" className="btn-ghost">
              Xem đợt nhập <ArrowRight size={15} />
            </Link>
          </div>
        </section>
      ) : visibleQuotes.length === 0 ? (
        <div className="qw-dash-card py-10 text-center">
          <p className="text-sm font-semibold text-[#0B1321]">Không có báo giá phù hợp bộ lọc.</p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setQuery('');
            }}
            className="btn-ghost mt-3 text-xs"
          >
            Hiện tất cả báo giá
          </button>
        </div>
      ) : (
        <UnassignedQuotesList
          quotes={visibleQuotes}
          batches={batches}
          onAssign={assignQuote}
          onReview={(q) => openDrawer({ quote: q })}
          onDelete={removeInboxQuote}
        />
      )}
    </div>
  );
}
