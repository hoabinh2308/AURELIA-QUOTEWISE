import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildFallbackSupplierMessage,
  buildSupplierQuestionItems,
  normalizeQuoteLanguage,
  resolveDraftAfterAiAttempt,
} from '../src/lib/supplier-questions';
import { buildStarterQuoteInputs } from '../src/lib/starter-seed';

describe('P6 — Checklist điểm cần hỏi lại xưởng & soạn 1 tin nhắn gửi xưởng', () => {
  it('chuyển báo giá Minh Phát thành danh sách checklist 2–3 dòng có nhãn tiếng Việt và giữ trích dẫn nguồn', () => {
    const minhPhat = buildStarterQuoteInputs('b-1')[2];
    expect(minhPhat.supplier_name).toBe('Xưởng Minh Phát');

    // Ở Ngăn kéo Bước 2 (ambiguities)
    const drawerItems = buildSupplierQuestionItems({
      ambiguities: minhPhat.ai_ambiguities,
      riskFlags: minhPhat.commercial_risk_flags,
    });
    expect(drawerItems).toHaveLength(2);
    expect(drawerItems[0].label).toBe('Phí giao hàng');
    expect(drawerItems[0].sourceQuote).toBe('Phí giao báo sau theo chành xe');
    expect(drawerItems[1].label).toBe('Thuế VAT');
    expect(drawerItems[1].sourceQuote).toBe('giá 66.000đ/cái');

    // Ở sub-tab Hỏi xưởng (gộp ambiguities + extraQuestions từ engine, tự khử trùng)
    const copilotItems = buildSupplierQuestionItems({
      ambiguities: minhPhat.ai_ambiguities,
      riskFlags: minhPhat.commercial_risk_flags,
      extraQuestions: [
        'Chốt phí vận chuyển trọn gói về kho shop cho đơn 200 cái',
        'Xác nhận giá báo đã bao gồm thuế VAT hay chưa',
        'Xác nhận cam kết hàng về kho shop trước ngày 2026-12-13',
      ],
    });
    expect(copilotItems).toHaveLength(3);
    expect(copilotItems[2].label).toBe('Thời gian giao hàng');
  });

  it('nhận diện đúng ngôn ngữ báo giá gốc (VI/ZH/EN, mặc định VI)', () => {
    expect(normalizeQuoteLanguage('zh')).toBe('zh');
    expect(normalizeQuoteLanguage('zh-CN')).toBe('zh');
    expect(normalizeQuoteLanguage('en')).toBe('en');
    expect(normalizeQuoteLanguage('vi')).toBe('vi');
    expect(normalizeQuoteLanguage(null)).toBe('vi');
    expect(normalizeQuoteLanguage(undefined)).toBe('vi');
  });

  it('tự dựng tin nhắn tiếng Việt đánh số 1, 2, 3 khi AI lỗi / 429 / ngoại tuyến và KHÔNG xóa nội dung người dùng đang có', () => {
    const fallback = buildFallbackSupplierMessage({
      supplierName: 'Xưởng Minh Phát',
      quantity: 200,
      unitLabel: 'cái',
      questions: [
        'Chốt phí vận chuyển trọn gói về kho shop cho đơn 200 cái',
        'Xác nhận giá báo đã bao gồm thuế VAT hay chưa',
        'Xác nhận ngày giao hàng cam kết',
      ],
    });

    expect(fallback).toContain('Chào Xưởng Minh Phát');
    expect(fallback).toContain('200 cái');
    expect(fallback).toContain('1. Chốt phí vận chuyển');
    expect(fallback).toContain('2. Xác nhận giá báo đã bao gồm thuế VAT');
    expect(fallback).toContain('3. Xác nhận ngày giao hàng cam kết');

    // Ô trống + AI lỗi/429 -> điền bản dựng sẵn đánh số 1, 2, 3
    const whenEmpty = resolveDraftAfterAiAttempt({
      existingDraft: '',
      aiDraftMessage: null,
      fallbackDraft: fallback,
    });
    expect(whenEmpty.usedFallback).toBe(true);
    expect(whenEmpty.preservedExisting).toBe(false);
    expect(whenEmpty.text).toBe(fallback);

    // Người dùng đang có chữ + AI lỗi/429 -> GIỮ NGUYÊN không xóa
    const userOwnText = 'Chào xưởng, cho mình hỏi thêm bảo hành vỡ gốm nhé.';
    const whenHasUserText = resolveDraftAfterAiAttempt({
      existingDraft: userOwnText,
      aiDraftMessage: null,
      fallbackDraft: fallback,
    });
    expect(whenHasUserText.usedFallback).toBe(true);
    expect(whenHasUserText.preservedExisting).toBe(true);
    expect(whenHasUserText.text).toBe(userOwnText);

    // AI trả về thành công -> dùng kết quả AI
    const whenAiOk = resolveDraftAfterAiAttempt({
      existingDraft: userOwnText,
      aiDraftMessage: '您好，请确认运费和含税价格。',
      fallbackDraft: fallback,
    });
    expect(whenAiOk.usedFallback).toBe(false);
    expect(whenAiOk.text).toBe('您好，请确认运费和含税价格。');
  });

  it('dùng chung SupplierQuestionsChecklist ở cả Ngăn kéo Bước 2 và sub-tab Hỏi xưởng (AI)', () => {
    const root = path.resolve(__dirname, '..');
    const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

    const checklistSrc = read('src/components/quotes/SupplierQuestionsChecklist.tsx');
    expect(checklistSrc).toContain('Soạn 1 tin nhắn gửi xưởng');
    expect(checklistSrc).toContain("task: 'draft_message'");
    expect(checklistSrc).toContain('Sao chép');
    expect(checklistSrc).toContain('Trích dẫn nguồn');
    expect(checklistSrc).toContain('resolveDraftAfterAiAttempt');

    const drawerSrc = read('src/components/quotes/QuoteExtractionDrawer.tsx');
    expect(drawerSrc).toContain('SupplierQuestionsChecklist');

    const copilotSrc = read('src/components/batches/NegotiationCopilot.tsx');
    expect(copilotSrc).toContain('SupplierQuestionsChecklist');
  });
});
