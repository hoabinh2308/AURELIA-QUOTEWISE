import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.7 — Pre-ranking comparability check "so sánh được không" ([AI 9])', () => {
  it('defines COMPARABILITY_CHECK_PROMPT in prompts.ts covering all 5 comparison dimensions', async () => {
    const prompts = await import('@/lib/ai/prompts');
    const mod = prompts as Record<string, { version?: string; systemInstruction?: string }>;

    expect(mod.COMPARABILITY_CHECK_PROMPT).toBeDefined();
    expect(mod.COMPARABILITY_CHECK_PROMPT.version).toBeTruthy();
    const instr = (mod.COMPARABILITY_CHECK_PROMPT.systemInstruction ?? '').toLowerCase();
    expect(instr).toContain('quy cách');
    expect(instr).toContain('chất lượng');
    expect(instr).toContain('hàng lỗi');
    expect(instr).toContain('phạm vi dịch vụ');
    expect(instr).toContain('điểm nhận giá');
  });

  it('deterministically flags price_basis and unit mismatches and validates AI source_quote without removing any quote', async () => {
    const comp = await import('@/lib/ai/comparability-guard');

    const mixedQuotes = [
      {
        id: 'q1',
        supplier_name: 'Xưởng May A',
        quoted_item_name: 'Áo thun 250gsm',
        quoted_unit: 'cái',
        conversion_factor: 1,
        price_basis: 'ex_factory' as const,
        raw_source_text: 'Giá tại xưởng chưa ship; vải cotton 250gsm; lỗi đổi trả 1-1',
      },
      {
        id: 'q2',
        supplier_name: 'Xưởng May B',
        quoted_item_name: 'Áo thun 180gsm',
        quoted_unit: 'cái',
        conversion_factor: 1,
        price_basis: 'delivered_shop' as const,
        raw_source_text: 'Giao tận kho HCM; vải TC 180gsm; hàng lỗi không đổi chỉ giảm 2% đơn sau',
      },
    ];

    const codeCheck = comp.checkBatchQuotesComparability(mixedQuotes);
    expect(codeCheck.comparable).toBe(false);
    expect(codeCheck.warnings.some((w) => w.dimension === 'price_basis')).toBe(true);
    // Đảm bảo không tự xóa hay loại bỏ ID báo giá nào
    expect(codeCheck.retainedQuoteIds).toEqual(['q1', 'q2']);

    // Kiểm tra guard đầu ra AI [AI 9]: cảnh báo thiếu source_quote bị loại; cảnh báo có source_quote được giữ lại
    const guarded = comp.verifyAiComparabilityWarnings({
      aiWarnings: [
        {
          dimension: 'quality',
          severity: 'high',
          supplier_name: 'Xưởng May B',
          source_quote: 'vải TC 180gsm',
          warning: 'Xưởng B dùng vải TC 180gsm mỏng hơn cotton 250gsm của Xưởng A.',
          suggested_question: 'Xác nhận định lượng 250gsm cotton 100% ở Xưởng B để so cùng chất lượng.',
        },
        {
          dimension: 'defect_handling',
          severity: 'medium',
          supplier_name: 'Xưởng May B',
          source_quote: 'hàng lỗi không đổi chỉ giảm 2% đơn sau',
          warning: 'Khác chính sách xử lý hàng lỗi so với đổi 1-1 của Xưởng A.',
          suggested_question: 'Đàm phán đổi/hoàn tiền với hàng lỗi vượt ngưỡng.',
        },
        {
          dimension: 'spec',
          severity: 'low',
          supplier_name: 'Xưởng May A',
          source_quote: '', // Bịa không trích nguồn -> phải lọc bỏ!
          warning: 'Cảnh báo không có trích dẫn nguồn.',
          suggested_question: 'Hỏi lại',
        },
      ],
      quotes: mixedQuotes,
    });

    expect(guarded.warnings.some((w) => w.source_quote === 'vải TC 180gsm')).toBe(true);
    expect(guarded.warnings.some((w) => w.source_quote === 'hàng lỗi không đổi chỉ giảm 2% đơn sau')).toBe(true);
    expect(guarded.warnings.some((w) => w.source_quote === '')).toBe(false);
    expect(guarded.retainedQuoteIds).toEqual(['q1', 'q2']);
  });

  it('wires check_comparability into /api/ai-assist and ComparisonMatrix without auto-removing quotes', () => {
    const api = fs.readFileSync(path.join(root, 'src/app/api/ai-assist/route.ts'), 'utf8');
    const matrix = fs.readFileSync(path.join(root, 'src/components/batches/ComparisonMatrix.tsx'), 'utf8');

    expect(api).toContain('check_comparability');
    expect(api).toContain('COMPARABILITY_CHECK_PROMPT');
    expect(matrix).toContain('checkBatchQuotesComparability');
    expect(matrix).toContain('check_comparability');
  });
});
