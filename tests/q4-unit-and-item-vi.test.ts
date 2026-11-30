import { describe, expect, it } from 'vitest';
import {
  areUnitsEquivalentAfterNormalization,
  normalizeUnitLabel,
  resolveLocalizedItemName,
} from '@/lib/unit-normalizer';
import { QUOTE_EXTRACTION_PROMPT, QUOTE_EXTRACTION_SCHEMA } from '@/lib/ai/prompts';
import { validateAndSanitizeExtractedQuote } from '@/lib/ai/validators';
import { toInput } from '@/lib/quote-mapper';
import { evaluateBatchQuotes } from '@/lib/economics-engine';
import type { Quote } from '@/types/database';

describe('Q4 — Chuẩn hóa đơn vị tiếng Trung & tự điền tên mặt hàng tiếng Việt', () => {
  it('ánh xạ chính xác toàn bộ bảng đơn vị cố định và giữ nguyên đơn vị lạ', () => {
    expect(normalizeUnitLabel('个')).toBe('cái');
    expect(normalizeUnitLabel('只')).toBe('cái');
    expect(normalizeUnitLabel('枚')).toBe('cái');
    expect(normalizeUnitLabel('件')).toBe('cái');
    expect(normalizeUnitLabel('套')).toBe('bộ');
    expect(normalizeUnitLabel('组')).toBe('bộ');
    expect(normalizeUnitLabel('箱')).toBe('thùng');
    expect(normalizeUnitLabel('包')).toBe('gói');
    expect(normalizeUnitLabel('盒')).toBe('hộp');
    expect(normalizeUnitLabel('卷')).toBe('cuộn');
    expect(normalizeUnitLabel('对')).toBe('đôi');
    expect(normalizeUnitLabel('双')).toBe('đôi');
    expect(normalizeUnitLabel('米')).toBe('mét');
    expect(normalizeUnitLabel('公斤')).toBe('kg');
    expect(normalizeUnitLabel('千克')).toBe('kg');

    // Đơn vị không có trong bảng -> giữ nguyên
    expect(normalizeUnitLabel('支')).toBe('支');
    expect(normalizeUnitLabel('pcs')).toBe('pcs');
    expect(normalizeUnitLabel('  lốc  ')).toBe('lốc');
    expect(normalizeUnitLabel('')).toBeNull();
    expect(normalizeUnitLabel(null)).toBeNull();

    // So sánh sau chuẩn hóa: 个 = cái
    expect(areUnitsEquivalentAfterNormalization('个', 'cái')).toBe(true);
    expect(areUnitsEquivalentAfterNormalization('套', 'bộ')).toBe(true);
    expect(areUnitsEquivalentAfterNormalization('箱', 'cái')).toBe(false);
  });

  it('bóc tách báo giá tiếng Trung mẫu: tự điền tên tiếng Việt, đơn vị "cái", giữ source_ref gốc và không báo thiếu quy đổi đơn vị', () => {
    const rawChinese =
      '产品：护眼学习台灯（USB充电款，三档调光）\n单价：18.5元/个，起订量100个，不含运费，定金30%。';

    const checked = validateAndSanitizeExtractedQuote({
      rawText: rawChinese,
      batchUnitLabel: 'cái',
      extracted: {
        supplier_name: 'Xưởng đèn Thâm Quyến',
        supplier_contact: null,
        quoted_item_name: '护眼学习台灯（USB充电款，三档调光）',
        product_name_vi: 'Đèn bàn học bảo vệ mắt (sạc USB, 3 mức sáng)',
        quoted_unit: '个',
        unit_price: 18.5,
        currency: 'CNY',
        source_language: 'zh',
        translated_text:
          'Sản phẩm: Đèn bàn học bảo vệ mắt (sạc USB, 3 mức sáng). Đơn giá 18.5 NDT/cái, MOQ 100 cái.',
        moq: 100,
        price_tiers: [],
        shipping_fee: null,
        shipping_status: 'unconfirmed',
        vat_percent: null,
        vat_status: 'unconfirmed',
        deposit_percent: 30,
        deposit_base: 'unconfirmed',
        estimated_delivery_date: null,
        lead_time_days: null,
        delivery_status: 'unconfirmed',
        quote_valid_until: null,
        field_entries: [
          { field: 'unit_price', source_ref: '单价：18.5元/个', certainty: 'direct' },
          { field: 'quoted_unit', source_ref: '18.5元/个', certainty: 'direct' },
          { field: 'moq', source_ref: '起订量100个', certainty: 'direct' },
        ],
        ai_ambiguities: [],
        commercial_risk_flags: [],
      },
    });

    // Đơn vị chuẩn hóa về "cái" và KHÔNG báo thiếu quy đổi đơn vị vì cái === cái
    expect(checked.sanitized.quoted_unit).toBe('cái');
    expect(checked.validationSummary.errorCodes).not.toContain('unit_conversion_missing');
    expect(checked.sanitized.ai_ambiguities.some((a) => a.field === 'quoted_unit')).toBe(false);

    // Mặt hàng báo giá dùng bản tiếng Việt
    expect(checked.sanitized.quoted_item_name).toBe(
      'Đèn bàn học bảo vệ mắt (sạc USB, 3 mức sáng)'
    );

    // source_ref vẫn giữ nguyên trích đoạn tiếng Trung gốc để không hỏng lớp chắn kiểm tra trích dẫn
    expect(checked.sanitized.field_provenance.quoted_unit.source_ref).toBe('18.5元/个');
    expect(checked.sanitized.field_provenance.unit_price.source_ref).toBe('单价：18.5元/个');
  });

  it('thiếu product_name_vi thì giữ tên gốc như cũ; thẻ kết luận không còn báo "Quy đổi đơn vị" khi đơn vị là 个 và đợt dùng cái', () => {
    expect(
      resolveLocalizedItemName({
        quoted_item_name: '护眼学习台灯（USB充电款，三档调光）',
        product_name_vi: null,
        source_language: 'zh',
      })
    ).toBe('护眼学习台灯（USB充电款，三档调光）');

    const quote: Quote = {
      id: 'q-zh-lamp',
      user_id: 'u-1',
      batch_id: 'b-1',
      doc_type: 'supplier_quote',
      supplier_name: 'Xưởng đèn Thâm Quyến',
      supplier_contact: null,
      source_type: 'text',
      raw_source_text: '产品：护眼学习台灯，18.5元/个',
      source_file_path: null,
      source_file_mime: null,
      pii_masked_before_ai: true,
      quoted_item_name: 'Đèn bàn học bảo vệ mắt (sạc USB, 3 mức sáng)',
      quoted_unit: '个',
      currency: 'CNY',
      fx_rate: 3550,
      unit_price: 18.5,
      moq: 100,
      price_tiers: [],
      shipping_fee: 0,
      shipping_status: 'included',
      vat_percent: 0,
      vat_status: 'included',
      deposit_percent: 30,
      deposit_base: 'goods_only',
      deposit_variants: [],
      estimated_delivery_date: null,
      lead_time_days: 7,
      delivery_status: 'confirmed',
      quote_valid_until: null,
      ai_ambiguities: [],
      commercial_risk_flags: [],
      what_if_overrides: null,
      user_notes: null,
      is_reviewed_by_user: true,
      created_at: '2026-11-30T00:00:00Z',
      updated_at: '2026-11-30T00:00:00Z',
    };

    const mapped = toInput(quote);
    expect(mapped.quotedUnit).toBe('cái');

    const [evalRes] = evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 150,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: null,
        platformFeePercent: null,
        contingencyPercent: 5,
        maxDepositBudget: null,
        requiredDeliveryDate: null,
        weights: { cost: 60, deposit: 20, speed: 20 },
      },
      [mapped]
    );

    expect(evalRes.missingItems.some((m) => m.includes('Quy đổi đơn vị'))).toBe(false);
    expect(evalRes.landedCostPerUnit).toBeCloseTo(65675, 2);

    // Schema & prompt bóc tách hiện có bổ sung product_name_vi (không gọi AI thêm lần nào)
    expect(QUOTE_EXTRACTION_SCHEMA.properties?.product_name_vi).toBeDefined();
    expect(QUOTE_EXTRACTION_PROMPT.systemInstruction).toContain('product_name_vi');
  });
});
