import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildStageRfqMessage,
  filterReusableShopMemories,
  getMarketDocumentChecklist,
} from '../src/lib/shop-memory';

describe('Phase 3.5 — Bộ nhớ theo shop (AI 12), mẫu hỏi hồ sơ theo thị trường & RFQ theo chặng', () => {
  it('Migration và schema.sql đồng bộ tạo bảng public.shop_memories kèm RLS riêng từng tài khoản', () => {
    const schema = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    const mig = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261126001100_phase3_shop_memories.sql'
      ),
      'utf8'
    );

    for (const sql of [schema, mig]) {
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.shop_memories');
      expect(sql).toContain("'freight_template', 'glossary_term', 'supplier_question_template', 'market_checklist_note'");
      expect(sql).toContain('ROW LEVEL SECURITY');
      expect(sql).toContain('auth.uid() = user_id');
    }
  });

  it('Mẫu hỏi hồ sơ theo thị trường trả danh sách ô trống phù hợp VN/CN/US và luôn kèm disclaimer không kết luận pháp lý', () => {
    const cnList = getMarketDocumentChecklist({ originCountryCode: 'CN' });
    const vnList = getMarketDocumentChecklist({ originCountryCode: 'VN' });
    const usList = getMarketDocumentChecklist({ originCountryCode: 'US' });

    expect(cnList.questions.length).toBeGreaterThanOrEqual(3);
    expect(vnList.questions.length).toBeGreaterThanOrEqual(2);
    expect(usList.questions.length).toBeGreaterThanOrEqual(2);
    expect(cnList.legalDisclaimer.toLowerCase()).toContain('không kết luận');
    expect(vnList.legalDisclaimer.toLowerCase()).toContain('không kết luận');
  });

  it('buildStageRfqMessage sinh yêu cầu báo giá theo chặng (factory/consolidation_hub/customs_freight/shop_delivery) bằng Việt/Anh/Trung, che PII và không tự gửi', () => {
    const viRfq = buildStageRfqMessage({
      stage: 'consolidation_hub',
      language: 'vi',
      productName: 'Áo khoác nỉ',
      quantity: 200,
      unitLabel: 'cái',
      originCountryCode: 'CN',
      destinationWarehouse: 'Kho Hà Nội',
      customNotes: 'Liên hệ 0912345678 STK 19033445566778',
    });

    expect(viRfq.autoSent).toBe(false);
    expect(viRfq.message).toContain('Áo khoác nỉ');
    expect(viRfq.message).toContain('200');
    expect(viRfq.message).not.toContain('0912345678');
    expect(viRfq.message).not.toContain('19033445566778');

    const zhRfq = buildStageRfqMessage({
      stage: 'factory',
      language: 'zh',
      productName: 'Jacket',
      quantity: 100,
      unitLabel: 'pcs',
      originCountryCode: 'CN',
    });
    expect(zhRfq.autoSent).toBe(false);
    expect(zhRfq.message).toContain('MOQ');
    expect(zhRfq.message).toContain('Jacket');
  });

  it('filterReusableShopMemories chỉ lấy bản ghi đã xác nhận khớp NCC/thị trường và không tự động ghi đè', () => {
    const matches = filterReusableShopMemories({
      supplierName: 'Vận chuyển Bắc Nam',
      originCountryCode: 'CN',
      memories: [
        {
          id: 'm1',
          user_id: 'u1',
          memory_kind: 'freight_template',
          supplier_name: 'Vận chuyển Bắc Nam',
          origin_country_code: 'CN',
          title: 'Biểu cước CN -> HN đã lưu',
          payload: { unit_rate: 8500 },
          confirmed_by_user: true,
          source_ref: 'Bảng giá T11',
          created_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-20T00:00:00Z',
        },
        {
          id: 'm2',
          user_id: 'u1',
          memory_kind: 'glossary_term',
          supplier_name: 'Xưởng khác',
          origin_country_code: 'TH',
          title: 'Chưa xác nhận',
          payload: {},
          confirmed_by_user: false,
          source_ref: null,
          created_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-20T00:00:00Z',
        },
      ],
    });

    expect(matches.items).toHaveLength(1);
    expect(matches.items[0].id).toBe('m1');
    expect(matches.autoApplied).toBe(false);
    expect(matches.requiresUserApplyClick).toBe(true);
  });

  it('Giao diện ShopMemoryAndRfqPanel tồn tại và gắn vào trang chi tiết đợt', () => {
    const panelPath = path.resolve(
      process.cwd(),
      'src/components/batches/ShopMemoryAndRfqPanel.tsx'
    );
    expect(fs.existsSync(panelPath)).toBe(true);
    const batchPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(workspace)/batches/[id]/page.tsx'),
      'utf8'
    );
    expect(batchPageSrc).toContain('ShopMemoryAndRfqPanel');
  });
});
