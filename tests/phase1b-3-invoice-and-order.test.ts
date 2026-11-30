import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.3 — AI invoice & order screenshot extraction, arithmetic check, double-count prevention & page 01/03 appendix guard (Ca 5 & Ca 6)', () => {
  it('defines dedicated invoice and order_screenshot dual-pass prompts with distinct versions', async () => {
    const prompts = await import('@/lib/ai/prompts');
    const mod = prompts as Record<string, { version?: string; docType?: string; systemInstruction?: string }>;

    expect(mod.INVOICE_PASS1_PROMPT).toBeDefined();
    expect(mod.INVOICE_PASS2_PROMPT).toBeDefined();
    expect(mod.INVOICE_PASS1_PROMPT.docType).toBe('invoice');
    expect(mod.INVOICE_PASS2_PROMPT.docType).toBe('invoice');
    expect(mod.INVOICE_PASS1_PROMPT.version).not.toBe(mod.INVOICE_PASS2_PROMPT.version);

    expect(mod.ORDER_SCREENSHOT_PASS1_PROMPT).toBeDefined();
    expect(mod.ORDER_SCREENSHOT_PASS2_PROMPT).toBeDefined();
    expect(mod.ORDER_SCREENSHOT_PASS1_PROMPT.docType).toBe('order_screenshot');
    expect(mod.ORDER_SCREENSHOT_PASS2_PROMPT.docType).toBe('order_screenshot');
    expect(mod.ORDER_SCREENSHOT_PASS1_PROMPT.version).not.toBe(mod.ORDER_SCREENSHOT_PASS2_PROMPT.version);
  });

  it('Ca nghiệm thu 5: Hóa đơn GTGT — verifies 270.194.927 + 21.615.594 = 291.810.521, preserves "Chưa cấp số", and excludes service fee 6.150.521 from double counting', async () => {
    const validator = await import('@/lib/ai/invoice-validator');
    const engine = await import('@/lib/economics-engine');

    const res = validator.validateInvoiceExtraction({
      extracted: {
        supplier_name: 'Công ty TNHH Cung Ứng ABC',
        invoice_number: null,
        invoice_status_label: 'Chưa cấp số',
        currency: 'VND',
        subtotal_before_tax: 270194927,
        tax_amount: 21615594,
        vat_percent: 8,
        stated_total: 291810521,
        page_indicator: '01/01',
        source_language: 'vi',
        translated_text: null,
        cost_lines: [
          {
            label: 'Phí dịch vụ vận chuyển đã gồm trong tiền hàng hóa đơn',
            cost_type: 'other',
            amount: 6150521,
            included_in_total: true,
            source_ref: 'Mục II.1 hóa đơn: 6.150.521 đ',
            certainty: 'direct',
          },
        ],
        field_entries: [],
        ai_ambiguities: [],
        commercial_risk_flags: [],
      },
      uploadedPageCount: 1,
      rawText: 'Hóa đơn GTGT — Chưa cấp số — Tổng tiền thanh toán: 291.810.521 đ',
    });

    expect(res.valid).toBe(true);
    expect(res.arithmeticMatched).toBe(true);
    expect(res.invoiceStatusLabel).toBe('Chưa cấp số');
    expect(res.errorCodes).toHaveLength(0);
    expect(res.normalizedCostLines).toHaveLength(1);
    expect(res.normalizedCostLines[0].status).toBe('included_in_total');
    expect(res.normalizedCostLines[0].amount).toBe(6150521);

    // Đảm bảo khi đưa dòng phí dịch vụ 6.150.521 vào aggregateQuoteCostLines không bị cộng đúp
    const agg = engine.aggregateQuoteCostLines({
      goodsCost: 270194927,
      effectiveQuantity: 1,
      lines: [
        {
          id: 'svc-1',
          costType: 'other',
          label: res.normalizedCostLines[0].label,
          calcMethod: 'fixed_total',
          amount: res.normalizedCostLines[0].amount,
          ratePercent: null,
          status: res.normalizedCostLines[0].status,
          payer: 'buyer',
          collectTiming: 'upfront',
        },
      ],
    });
    expect(agg.confirmedExtraCosts).toBe(0);
    expect(agg.upfrontExtraCosts).toBe(0);

    // Nếu tổng tiền trên hóa đơn sai số học (hàng + thuế != tổng) -> phải báo lỗi
    const mismatch = validator.validateInvoiceExtraction({
      extracted: {
        supplier_name: 'Công ty X',
        invoice_number: '0001234',
        invoice_status_label: null,
        currency: 'VND',
        subtotal_before_tax: 270194927,
        tax_amount: 21615594,
        vat_percent: 8,
        stated_total: 299999999,
        page_indicator: null,
        source_language: 'vi',
        translated_text: null,
        cost_lines: [],
        field_entries: [],
        ai_ambiguities: [],
        commercial_risk_flags: [],
      },
      uploadedPageCount: 1,
      rawText: '',
    });
    expect(mismatch.valid).toBe(false);
    expect(mismatch.arithmeticMatched).toBe(false);
    expect(mismatch.errorCodes).toContain('invoice_total_mismatch');
  });

  it('Ca nghiệm thu 6: Ảnh đơn hàng trang 01/03 — flags "thiếu phụ lục" and keeps masked/redacted parts strictly null without guessing', async () => {
    const validator = await import('@/lib/ai/invoice-validator');

    const pageInfo = validator.parsePageIndicator('Trang 01/03');
    expect(pageInfo).toEqual({
      currentPage: 1,
      totalPages: 3,
      isIncompleteMultiPage: true,
    });

    const orderRes = validator.validateOrderScreenshotExtraction({
      extracted: {
        platform_or_supplier: '[REDACTED]',
        order_status: 'Chờ thanh toán',
        currency: 'VND',
        subtotal_before_tax: 5000000,
        shipping_fee: null,
        tax_amount: null,
        stated_total: null,
        page_indicator: '01/03',
        has_attachment_appendix: false,
        item_summary: 'Đèn LED công nghiệp — người nhận [MASKED]',
        total_quantity: 50,
        unit_price: 100000,
        source_language: 'vi',
        translated_text: null,
        cost_lines: [],
        field_entries: [],
        ai_ambiguities: [],
        commercial_risk_flags: [],
      },
      uploadedPageCount: 1,
      rawText: 'Đơn hàng 01/03',
    });

    expect(orderRes.missingAppendix).toBe(true);
    expect(orderRes.sanitized.platform_or_supplier).toBeNull();
    expect(orderRes.sanitized.shipping_fee).toBeNull();
    expect(
      orderRes.sanitized.commercial_risk_flags.some((f) =>
        f.warning.toLowerCase().includes('thiếu phụ lục')
      )
    ).toBe(true);
    expect(
      orderRes.sanitized.ai_ambiguities.some((a) =>
        a.suggested_question.toLowerCase().includes('01/03') ||
        a.reason.toLowerCase().includes('thiếu phụ lục')
      )
    ).toBe(true);
  });

  it('wires dual-pass invoice and order_screenshot prompts & validators in API route and drawer', () => {
    const route = fs.readFileSync(path.join(root, 'src/app/api/extract-quote/route.ts'), 'utf8');
    const drawer = fs.readFileSync(path.join(root, 'src/components/quotes/QuoteExtractionDrawer.tsx'), 'utf8');

    expect(route).toContain('INVOICE_PASS1_PROMPT');
    expect(route).toContain('ORDER_SCREENSHOT_PASS1_PROMPT');
    expect(route).toContain('validateInvoiceExtraction');
    expect(route).toContain('validateOrderScreenshotExtraction');

    expect(drawer).toContain('Chưa cấp số');
    expect(drawer).toContain('thiếu phụ lục');
  });
});
