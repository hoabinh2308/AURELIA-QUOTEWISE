import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  autoAcceptDirectProvenance,
  buildPersistedProvenance,
  getBlockingCostFieldWarnings,
  isCostEngineBlockingField,
  partitionProvenanceQueue,
  type CostBlockingCheckForm,
} from '@/lib/quote-review-queue';
import { toInput } from '@/lib/quote-mapper';
import { evaluateBatchQuotes } from '@/lib/economics-engine';
import type { Quote } from '@/types/database';

const root = process.cwd();

const BASE_FORM: CostBlockingCheckForm = {
  currency: 'VND',
  unit_price: '80000',
  moq: '100',
  fx_rate: '',
  shipping_status: 'confirmed',
  shipping_fee: '200000',
  vat_status: 'included',
  vat_percent: '',
};

describe('P8 — Bước 2 Nhập & kiểm tra số liệu: chỉ hỏi mục cần xử lý, giữ nguyên quy tắc AI ước lượng', () => {
  it('tự chấp nhận trường Có ghi rõ (direct) và giữ nguyên chưa xác nhận cho AI ước lượng (inferred)', () => {
    const normalized = autoAcceptDirectProvenance({
      unit_price: { source_ref: 'Giá 80k', certainty: 'direct', confirmed_by_user: false },
      shipping_fee: { source_ref: 'ship tầm 200k', certainty: 'inferred', confirmed_by_user: false },
      moq: { source_ref: null, certainty: 'missing', confirmed_by_user: false },
    });

    expect(normalized.unit_price.confirmed_by_user).toBe(true);
    expect(normalized.shipping_fee.confirmed_by_user).toBe(false);
    expect(normalized.moq.confirmed_by_user).toBe(false);

    const persisted = buildPersistedProvenance(normalized);
    expect(persisted.persistedProvenance.unit_price.confirmed_by_user).toBe(true);
    expect(persisted.persistedProvenance.shipping_fee.confirmed_by_user).toBe(false);
    expect(persisted.hasUnconfirmedInferred).toBe(true);
  });

  it('tách hàng đợi đúng: AI ước lượng & Chưa có lên đầu kèm nhãn chặn giá vốn, Có ghi rõ gom vào nhóm thu gọn', () => {
    const prov = autoAcceptDirectProvenance({
      unit_price: { source_ref: '80k/cái', certainty: 'direct', confirmed_by_user: false },
      quoted_unit: { source_ref: 'cái', certainty: 'direct', confirmed_by_user: false },
      deposit_percent: { source_ref: null, certainty: 'missing', confirmed_by_user: false },
      shipping_fee: { source_ref: 'ship ~200k', certainty: 'inferred', confirmed_by_user: false },
      moq: { source_ref: null, certainty: 'missing', confirmed_by_user: false },
    });

    const { actionItems, directItems } = partitionProvenanceQueue(prov, {
      ...BASE_FORM,
      currency: 'CNY',
      moq: '',
      fx_rate: '',
    });

    expect(directItems.map((i) => i.field)).toEqual(['unit_price', 'quoted_unit']);
    // shipping_fee (inferred, blocking) phải đứng trước moq & fx_rate (missing, blocking) và trước deposit_percent (non-blocking)
    expect(actionItems[0].field).toBe('shipping_fee');
    expect(actionItems[0].isBlockingCost).toBe(true);
    expect(actionItems.some((i) => i.field === 'fx_rate' && i.isBlockingCost)).toBe(true);
    expect(actionItems[actionItems.length - 1].field).toBe('deposit_percent');
    expect(actionItems[actionItems.length - 1].isBlockingCost).toBe(false);

    expect(isCostEngineBlockingField('fx_rate', 'VND')).toBe(false);
    expect(isCostEngineBlockingField('fx_rate', 'CNY')).toBe(true);
    expect(isCostEngineBlockingField('deposit_percent', 'VND')).toBe(false);
  });

  it('nút Lưu và Lưu tạm chỉ cảnh báo khi còn trường chặn tính toán giá vốn', () => {
    // Đủ 5 nhóm chặn giá vốn -> không cảnh báo (dù cọc/ngày giao trống)
    const noWarn = getBlockingCostFieldWarnings(BASE_FORM, {
      unit_price: { source_ref: '80k', certainty: 'direct', confirmed_by_user: true },
      deposit_percent: { source_ref: null, certainty: 'missing', confirmed_by_user: false },
    });
    expect(noWarn).toEqual([]);

    // Ngoại tệ thiếu tỷ giá + shipping inferred chưa xác nhận + VAT chưa rõ -> cảnh báo đúng 3 trường
    const warns = getBlockingCostFieldWarnings(
      {
        ...BASE_FORM,
        currency: 'CNY',
        fx_rate: '',
        vat_status: 'unconfirmed',
      },
      {
        shipping_fee: { source_ref: 'ship ~200k', certainty: 'inferred', confirmed_by_user: false },
      }
    );
    expect(warns.map((w) => w.field)).toEqual(['fx_rate', 'shipping_fee', 'vat_percent']);
  });

  it('quy tắc bắt buộc: trường AI ước lượng chưa xác nhận vẫn bị loại khỏi kết quả so sánh kể cả khi bấm Lưu', () => {
    const baseQuote: Quote = {
      id: 'q-p8-inferred',
      user_id: 'u-1',
      batch_id: 'b-1',
      doc_type: 'supplier_quote',
      supplier_name: 'Xưởng Test P8',
      supplier_contact: null,
      source_type: 'text',
      raw_source_text: 'Giá 80k, MOQ 100, ship dự kiến 200k',
      source_file_path: null,
      source_file_mime: null,
      pii_masked_before_ai: true,
      quoted_item_name: 'Áo thun',
      quoted_unit: 'cái',
      unit_price: 80000,
      moq: 100,
      price_tiers: [],
      shipping_fee: 200000,
      shipping_status: 'confirmed',
      vat_percent: null,
      vat_status: 'included',
      deposit_percent: 30,
      deposit_base: 'goods_only',
      deposit_variants: [],
      estimated_delivery_date: null,
      lead_time_days: 5,
      delivery_status: 'unconfirmed',
      quote_valid_until: null,
      ai_ambiguities: [],
      commercial_risk_flags: [],
      what_if_overrides: null,
      user_notes: null,
      // Kể cả khi cờ is_reviewed_by_user = true, shipping_fee inferred chưa xác nhận vẫn phải bị loại
      is_reviewed_by_user: true,
      field_provenance: {
        unit_price: { source_ref: 'Giá 80k', certainty: 'direct', confirmed_by_user: true },
        shipping_fee: { source_ref: 'ship dự kiến 200k', certainty: 'inferred', confirmed_by_user: false },
      },
      created_at: '2026-11-29T00:00:00Z',
      updated_at: '2026-11-29T00:00:00Z',
    };

    const batchCfg = {
      procurementMode: 'regular_restock' as const,
      targetQuantity: 100,
      usableInventory: 0,
      unitLabel: 'cái',
      expectedSellingPrice: null,
      platformFeePercent: null,
      maxDepositBudget: null,
      requiredDeliveryDate: null,
      weights: { cost: 60, deposit: 20, speed: 20 },
    };

    const blockedEval = evaluateBatchQuotes(batchCfg, [toInput(baseQuote)])[0];
    expect(blockedEval.shippingCost).toBe(0);
    expect(blockedEval.isProvisional).toBe(true);

    const confirmedQuote: Quote = {
      ...baseQuote,
      field_provenance: {
        ...baseQuote.field_provenance,
        shipping_fee: { source_ref: 'ship dự kiến 200k', certainty: 'inferred', confirmed_by_user: true },
      },
    };
    const confirmedEval = evaluateBatchQuotes(batchCfg, [toInput(confirmedQuote)])[0];
    expect(confirmedEval.shippingCost).toBe(200000);
  });

  it('QuoteExtractionDrawer Bước 2 gom mục đã rõ thành 1 dòng thu gọn, sửa tại chỗ, gắn nhãn chặn giá vốn và thu gọn Phần 2 mặc định', () => {
    const drawerSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );

    expect(drawerSrc).toContain('Đã đọc rõ {reviewDirectItems.length} mục');
    expect(drawerSrc).toContain('Cần để tính giá vốn');
    expect(drawerSrc).toContain('renderInlineQueueEditor');
    expect(drawerSrc).toContain('blockingCostWarnings');
    expect(drawerSrc).toContain('const [showAdvancedBlock, setShowAdvancedBlock] = useState(false)');
    expect(drawerSrc).toContain('const [showDirectFields, setShowDirectFields] = useState(false)');
    expect(drawerSrc).toContain('buildPersistedProvenance(fieldProvenance)');
  });
});
