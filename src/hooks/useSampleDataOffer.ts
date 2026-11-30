'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { formatDbError } from '@/components/layout/db-error';
import {
  buildSampleOfferMetadataUpdate,
  seedStarterBatchForUser,
  shouldShowSampleOffer,
  type SampleOfferMetadata,
} from '@/lib/starter-seed';

export interface UseSampleDataOfferOptions {
  /** Truyền trực tiếp từ trang nếu đã tải danh sách đợt; nếu bỏ trống hook tự kiểm tra. */
  hasAnyBatch?: boolean;
  /** Khi trang cha đang tải dữ liệu ban đầu, chờ tải xong để tránh nhấp nháy lời mời. */
  dataLoading?: boolean;
}

export interface UseSampleDataOfferResult {
  visible: boolean;
  loading: boolean;
  accepting: boolean;
  error: string | null;
  accept: () => Promise<{ batchId: string | null; error: string | null }>;
  dismiss: () => Promise<void>;
}

/**
 * Hook dùng chung kiểm soát lời mời trải nghiệm chỉ xuất hiện ở lần đăng nhập đầu tiên.
 * Lưu cờ sample_offer_session và sample_offer_done trong Supabase Auth user_metadata.
 */
export function useSampleDataOffer(
  options: UseSampleDataOfferOptions = {}
): UseSampleDataOfferResult {
  const { hasAnyBatch: hasAnyBatchProp, dataLoading = false } = options;
  const router = useRouter();

  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stampedSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (dataLoading) return;
    let active = true;

    async function evaluate() {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!active || !user) {
        if (active) {
          setVisible(false);
          setLoading(false);
        }
        return;
      }

      let hasAnyBatch = Boolean(hasAnyBatchProp);
      if (hasAnyBatchProp === undefined) {
        const { count } = await supabase
          .from('procurement_batches')
          .select('id', { count: 'exact', head: true });
        if (!active) return;
        hasAnyBatch = (count ?? 0) > 0;
      }

      const sid = user.last_sign_in_at ?? null;
      const meta = (user.user_metadata ?? {}) as SampleOfferMetadata;

      const canShow = shouldShowSampleOffer({
        lastSignInAt: sid,
        metadata: meta,
        hasAnyBatch,
      });

      if (!active) return;
      setVisible(canShow);
      setLoading(false);

      // Lần hiển thị đầu tiên (chưa có sample_offer_session): ghi sample_offer_session = sid
      const existingSession =
        typeof meta.sample_offer_session === 'string' ? meta.sample_offer_session.trim() : '';
      if (canShow && sid && !existingSession && stampedSessionRef.current !== sid) {
        stampedSessionRef.current = sid;
        const nextMeta = buildSampleOfferMetadataUpdate(meta, {
          sample_offer_session: sid,
        });
        await supabase.auth.updateUser({ data: nextMeta });
        const refreshed = await supabase.auth.getUser();
        if (!active || !refreshed.data.user) return;
        const nextVisible = shouldShowSampleOffer({
          lastSignInAt: refreshed.data.user.last_sign_in_at ?? null,
          metadata: (refreshed.data.user.user_metadata ?? {}) as SampleOfferMetadata,
          hasAnyBatch,
        });
        setVisible(nextVisible);
      }
    }

    void evaluate();

    return () => {
      active = false;
    };
  }, [hasAnyBatchProp, dataLoading]);

  const dismiss = useCallback(async () => {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    setVisible(false);
    if (!user) return;

    const nextMeta = buildSampleOfferMetadataUpdate(
      (user.user_metadata ?? {}) as Record<string, unknown>,
      { sample_offer_done: true }
    );
    await supabase.auth.updateUser({ data: nextMeta });
    await supabase.auth.getUser();
  }, []);

  const accept = useCallback(async (): Promise<{ batchId: string | null; error: string | null }> => {
    if (accepting) return { batchId: null, error: null };
    setAccepting(true);
    setError(null);

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const existingMeta = (user.user_metadata ?? {}) as Record<string, unknown>;
      const patch: Partial<{ sample_offer_session: string; sample_offer_done: boolean }> = {
        sample_offer_done: true,
      };
      if (user.last_sign_in_at && !existingMeta.sample_offer_session) {
        patch.sample_offer_session = user.last_sign_in_at;
      }
      await supabase.auth.updateUser({
        data: buildSampleOfferMetadataUpdate(existingMeta, patch),
      });
      await supabase.auth.getUser();
    }

    setVisible(false);

    const res = await seedStarterBatchForUser(supabase);
    if (res.error || !res.batchId) {
      const msg = formatDbError(res.error);
      setError(msg);
      setAccepting(false);
      return { batchId: null, error: msg };
    }

    // Điều hướng vào /batches/[id] để Guided Tour của màn đó tự chạy theo cơ chế lần đầu hiện có
    router.push(`/batches/${res.batchId}`);
    return { batchId: res.batchId, error: null };
  }, [accepting, router]);

  return {
    visible,
    loading,
    accepting,
    error,
    accept,
    dismiss,
  };
}
