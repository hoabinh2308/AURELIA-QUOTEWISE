import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createBatchRecord,
  deleteBatchRecord,
  deleteQuoteAndSourceFile,
  saveQuoteRecord,
  type CreateBatchInput,
  type SaveQuoteInput,
} from '@/lib/procurement-actions';
import { runWithRetry, type DbErrorLike } from '@/components/layout/db-error';

export const STARTER_BATCH_PREFIX = '[Mẫu]';
export const STARTER_BATCH_TITLE = '[Mẫu] Đèn ngủ gốm thủ công';
export const STARTER_DATA_BUTTON_LABEL = 'Dùng dữ liệu mẫu';
export const DELETE_STARTER_DATA_BUTTON_LABEL = 'Xóa dữ liệu mẫu';
export const RECREATE_STARTER_DATA_BUTTON_LABEL = 'Tạo lại dữ liệu mẫu';

export interface SampleOfferMetadata {
  sample_offer_done?: unknown;
  sample_offer_session?: unknown;
  [key: string]: unknown;
}

export interface ShouldShowSampleOfferInput {
  lastSignInAt: string | null | undefined;
  metadata: SampleOfferMetadata | null | undefined;
  hasAnyBatch: boolean;
}

/**
 * Quy tắc hiển thị lời mời trải nghiệm ở lần đăng nhập đầu tiên:
 * visible = !m.sample_offer_done && !hasAnyBatch && (!m.sample_offer_session || m.sample_offer_session === sid)
 */
export function shouldShowSampleOffer(input: ShouldShowSampleOfferInput): boolean {
  if (input.hasAnyBatch) return false;
  const sid = (input.lastSignInAt ?? '').trim();
  if (!sid) return false;
  const m = input.metadata ?? {};
  if (m.sample_offer_done === true) return false;
  const savedSession =
    typeof m.sample_offer_session === 'string' ? m.sample_offer_session.trim() : '';
  return savedSession === '' || savedSession === sid;
}

/**
 * Gộp khóa mới vào user_metadata trong khi luôn giữ nguyên toàn bộ khóa cũ (shop_name, display_name...).
 */
export function buildSampleOfferMetadataUpdate(
  existingMetadata: Record<string, unknown> | null | undefined,
  patch: Partial<{ sample_offer_session: string; sample_offer_done: boolean }>
): Record<string, unknown> {
  return {
    ...(existingMetadata ?? {}),
    ...patch,
  };
}

export const QUICK_PASTE_QUOTE_PRESETS = {
  vi: {
    label: 'Dán báo giá mẫu (tiếng Việt)',
    language: 'vi' as const,
    text: 'Dạ chào anh/chị, đèn ngủ gốm thủ công bên em giá 70.000đ/cái, lấy từ 200 cái. Từ 500 cái giảm còn 66.000đ/cái. Giá đã gồm VAT, ship báo sau theo chành xe. Đặt cọc 30% khi lên đơn, giao hàng sau 7 ngày.',
  },
  zh: {
    label: 'Dán báo giá mẫu (tiếng Trung)',
    language: 'zh' as const,
    text: '您好，这款手工陶瓷小夜灯起订量300个，单价18元，含税，包邮到友谊关。下单先付30%定金，尾款发货前付清，现货3天内发货。',
  },
};

function addDaysIso(baseDate: Date, days: number): string {
  const next = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, '0');
  const d = String(next.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildStarterBatchInput(now = new Date()): CreateBatchInput {
  return {
    title: STARTER_BATCH_TITLE,
    product_name: 'Đèn ngủ gốm thủ công',
    unit_label: 'cái',
    procurement_mode: 'regular_restock',
    target_quantity: 200,
    usable_inventory: 0,
    expected_selling_price: 150000,
    platform_fee_percent: 10,
    target_profit_per_unit: 30000,
    contingency_percent: 5,
    selling_fee_lines: [
      {
        id: 'sf-starter-platform',
        label: 'Phí sàn TMĐT',
        basis: 'listed_price',
        ratePercent: 10,
        fixedAmount: null,
        payer: 'shop',
        status: 'confirmed',
      },
      {
        id: 'sf-starter-other',
        label: 'Chi phí bán khác (đóng gói, vận hành)',
        basis: 'fixed_per_order',
        ratePercent: null,
        fixedAmount: 5000,
        payer: 'shop',
        status: 'confirmed',
      },
    ],
    max_deposit_budget: 8000000,
    required_delivery_date: addDaysIso(now, 14),
    origin_country_code: 'VN',
    default_currency: 'VND',
    default_weight_unit: 'kg',
    default_length_unit: 'cm',
  };
}

export function buildStarterQuoteInputs(batchId: string, now = new Date()): SaveQuoteInput[] {
  return [
    {
      batch_id: batchId,
      doc_type: 'supplier_quote',
      supplier_name: 'Xưởng Gốm An Lạc',
      seller_type: 'verified',
      quoted_item_name: 'Đèn ngủ gốm thủ công',
      quoted_unit: 'cái',
      currency: 'VND',
      price_basis: 'delivered_shop',
      unit_price: 70000,
      moq: 200,
      price_tiers: [],
      shipping_status: 'included',
      shipping_fee: null,
      vat_status: 'included',
      vat_percent: null,
      deposit_percent: 30,
      deposit_base: 'goods_only',
      delivery_status: 'confirmed',
      lead_time_days: 7,
      estimated_delivery_date: addDaysIso(now, 7),
      source_type: 'text',
      raw_source_text:
        'Báo giá đèn ngủ gốm thủ công: 70.000đ/cái, MOQ 200 cái. Phí giao đã bao gồm trong giá, đã gộp VAT. Đặt cọc 30% trên tiền hàng, giao hàng sau 7 ngày.',
      source_language: 'vi',
      is_reviewed_by_user: true,
      ai_ambiguities: [],
      commercial_risk_flags: [],
      user_notes: 'Giá đã bao gồm giao hàng và VAT, đủ dữ liệu để đối chiếu trực tiếp.',
    },
    {
      batch_id: batchId,
      doc_type: 'supplier_quote',
      supplier_name: 'Xưởng Hưng Thịnh',
      seller_type: 'self_declared',
      quoted_item_name: 'Đèn ngủ gốm thủ công',
      quoted_unit: 'cái',
      currency: 'VND',
      price_basis: 'ex_factory',
      unit_price: 62000,
      moq: 300,
      price_tiers: [],
      shipping_status: 'confirmed',
      shipping_fee: 3000000,
      vat_status: 'confirmed',
      vat_percent: 8,
      deposit_percent: 50,
      deposit_base: 'total_order',
      delivery_status: 'confirmed',
      lead_time_days: 10,
      estimated_delivery_date: addDaysIso(now, 10),
      source_type: 'text',
      raw_source_text:
        'Đèn ngủ gốm thủ công giá xưởng 62.000đ/cái, MOQ 300 cái. Phí giao tách riêng 3.000.000đ, VAT 8% chưa gộp. Đặt cọc 50% trên tổng đơn, giao sau 10 ngày.',
      source_language: 'vi',
      is_reviewed_by_user: true,
      ai_ambiguities: [],
      commercial_risk_flags: [],
      user_notes:
        'Đơn giá thấp nhất nhưng MOQ 300 (dư 100 cái), cộng thêm phí giao và VAT 8%, cọc 50% tổng đơn.',
    },
    {
      batch_id: batchId,
      doc_type: 'supplier_quote',
      supplier_name: 'Xưởng Minh Phát',
      seller_type: 'unknown',
      quoted_item_name: 'Đèn ngủ gốm thủ công',
      quoted_unit: 'cái',
      currency: 'VND',
      price_basis: 'unknown',
      unit_price: 66000,
      moq: 100,
      price_tiers: [],
      shipping_status: 'unconfirmed',
      shipping_fee: null,
      vat_status: 'unconfirmed',
      vat_percent: null,
      deposit_percent: 30,
      deposit_base: 'goods_only',
      delivery_status: 'unconfirmed',
      lead_time_days: null,
      estimated_delivery_date: null,
      source_type: 'text',
      raw_source_text:
        'Đèn ngủ gốm thủ công giá 66.000đ/cái, MOQ 100 cái. Phí giao báo sau theo chành xe, cọc 30% tiền hàng.',
      source_language: 'vi',
      is_reviewed_by_user: true,
      ai_ambiguities: [
        {
          field: 'shipping_fee',
          source_quote: 'Phí giao báo sau theo chành xe',
          reason: 'Chưa có mức cước vận chuyển cụ thể về kho shop',
          suggested_question: 'Chốt phí vận chuyển trọn gói về kho shop cho đơn 200 cái',
        },
        {
          field: 'vat_status',
          source_quote: 'giá 66.000đ/cái',
          reason: 'Chưa xác nhận đơn giá đã bao gồm thuế VAT hay chưa',
          suggested_question: 'Xác nhận giá báo đã bao gồm thuế VAT hay chưa',
        },
      ],
      commercial_risk_flags: [],
      user_notes: 'Phí giao báo sau theo chành xe, chưa rõ VAT và ngày giao cam kết.',
    },
  ];
}

export async function seedStarterBatchForUser(
  supabase: SupabaseClient
): Promise<{ batchId: string | null; error: DbErrorLike | null }> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError) {
    return { batchId: null, error: authError };
  }
  if (!user) {
    return {
      batchId: null,
      error: { message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' },
    };
  }

  const now = new Date();
  const batchRes = await createBatchRecord(
    supabase as never,
    user.id,
    buildStarterBatchInput(now)
  );
  if (batchRes.error || !batchRes.data?.id) {
    return {
      batchId: null,
      error: batchRes.error ?? { message: 'Không tạo được đợt nhập trải nghiệm.' },
    };
  }

  const batchId = batchRes.data.id;
  const createdQuoteIds: string[] = [];
  const quoteInputs = buildStarterQuoteInputs(batchId, now);

  for (const quoteInput of quoteInputs) {
    const qRes = await saveQuoteRecord(supabase as never, user.id, quoteInput);
    if (qRes.error) {
      for (const qid of createdQuoteIds) {
        await deleteQuoteAndSourceFile(
          supabase as never,
          { id: qid, source_file_path: null },
          null
        );
      }
      await deleteBatchRecord(supabase as never, batchId);
      return { batchId: null, error: qRes.error };
    }
    if (qRes.data?.id) {
      createdQuoteIds.push(qRes.data.id);
    }
  }

  return { batchId, error: null };
}

export async function listStarterBatches(
  supabase: SupabaseClient
): Promise<{ batches: Array<{ id: string; title: string }>; error: DbErrorLike | null }> {
  const { data, error } = await supabase
    .from('procurement_batches')
    .select('id, title')
    .order('created_at', { ascending: false });

  if (error) {
    return { batches: [], error };
  }

  const matched = ((data ?? []) as Array<{ id: string; title: string }>).filter((b) =>
    typeof b.title === 'string' && b.title.startsWith(STARTER_BATCH_PREFIX)
  );
  return { batches: matched, error: null };
}

export async function deleteStarterBatchesForUser(
  supabase: SupabaseClient
): Promise<{ deletedCount: number; error: DbErrorLike | null }> {
  const { batches, error: listError } = await listStarterBatches(supabase);
  if (listError) {
    return { deletedCount: 0, error: listError };
  }
  if (batches.length === 0) {
    return { deletedCount: 0, error: null };
  }

  let deletedCount = 0;
  for (const batch of batches) {
    const { data: quoteRows, error: qFetchError } = await supabase
      .from('supplier_quotes')
      .select('id, source_file_path')
      .eq('batch_id', batch.id);

    if (qFetchError) {
      return { deletedCount, error: qFetchError };
    }

    // Xóa đợt trước qua deleteBatchRecord để ON DELETE CASCADE dọn bảng con (gồm plan_versions
    // có trigger chặn UPDATE từ ON DELETE SET NULL khi xóa báo giá trước), sau đó xóa các báo giá đi kèm.
    const delBatchRes = await runWithRetry(() => deleteBatchRecord(supabase as never, batch.id));
    if (delBatchRes.error) {
      return { deletedCount, error: delBatchRes.error };
    }

    for (const q of (quoteRows ?? []) as Array<{ id: string; source_file_path: string | null }>) {
      const delQuoteRes = await runWithRetry(() =>
        deleteQuoteAndSourceFile(supabase as never, q, null)
      );
      if (delQuoteRes.error) {
        return { deletedCount, error: delQuoteRes.error };
      }
    }
    deletedCount += 1;
  }

  return { deletedCount, error: null };
}
