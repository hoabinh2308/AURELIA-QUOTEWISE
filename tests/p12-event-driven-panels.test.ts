import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getFrozenPlanPanelVisibility,
  shouldShowIncidentsPanel,
} from '@/lib/batch-event-visibility';
import { buildPlanVersionSnapshot, resolveFrozenView } from '@/lib/plan-versions';
import { detectCarrierDeliveredWarehouseZeroDiscrepancies } from '@/lib/economics-engine';
import type { Batch, PlanVersion, Quote } from '@/types/database';

const root = process.cwd();

describe('P12 — Hiện theo sự kiện: BatchIncidentsPanel & FrozenPlanVersionsPanel', () => {
  it('Bước 3: ẩn BatchIncidentsPanel khi mới chốt, tự hiện khi có sự cố / lệch giao nhận / bấm Báo sự cố', () => {
    expect(
      shouldShowIncidentsPanel({
        incidentCount: 0,
        discrepancyCount: 0,
        manualOpen: false,
      })
    ).toBe(false);

    // Đánh dấu hãng báo đã giao mà kho nhận 0 -> có cảnh báo lệch giao nhận -> khối sự cố tự hiện
    const discrepancies = detectCarrierDeliveredWarehouseZeroDiscrepancies({
      shipments: [
        {
          id: 'ship-1',
          trackingCode: 'VN123',
          carrierName: 'GHTK',
          currentMilestone: 'carrier_delivered',
          carrierMarkedDelivered: true,
        },
      ],
      shipmentEvents: [],
      receipts: [],
    });
    expect(discrepancies.length).toBe(1);
    expect(
      shouldShowIncidentsPanel({
        incidentCount: 0,
        discrepancyCount: discrepancies.length,
        manualOpen: false,
      })
    ).toBe(true);

    // Đã có sự cố hoặc người dùng bấm nút Báo sự cố
    expect(
      shouldShowIncidentsPanel({
        incidentCount: 1,
        discrepancyCount: 0,
        manualOpen: false,
      })
    ).toBe(true);
    expect(
      shouldShowIncidentsPanel({
        incidentCount: 0,
        discrepancyCount: 0,
        manualOpen: true,
      })
    ).toBe(true);
  });

  it('FrozenPlanVersionsPanel: mới chốt chỉ hiện gọn v1; sửa đơn giá báo giá gốc sau chốt thì hiện nút tạo v2; có v2 mới hiện bảng so sánh v1→v2', () => {
    const batch: Batch = {
      id: 'b-1',
      user_id: 'u-1',
      title: 'Đợt T12',
      product_name: 'Đèn ngủ',
      unit_label: 'cái',
      procurement_mode: 'regular_restock',
      target_quantity: 100,
      usable_inventory: 0,
      expected_selling_price: 200000,
      platform_fee_percent: 10,
      max_deposit_budget: 10000000,
      required_delivery_date: null,
      weight_cost: 60,
      weight_deposit: 20,
      weight_speed: 20,
      selected_quote_id: 'q-1',
      selection_note: null,
      status: 'selected',
      created_at: '2026-11-29T00:00:00Z',
      updated_at: '2026-11-29T00:00:00Z',
    };

    const quote: Quote = {
      id: 'q-1',
      user_id: 'u-1',
      batch_id: 'b-1',
      doc_type: 'supplier_quote',
      supplier_name: 'Xưởng An Lạc',
      supplier_contact: null,
      source_type: 'text',
      raw_source_text: 'Giá 80k/cái',
      source_file_path: null,
      source_file_mime: null,
      pii_masked_before_ai: true,
      quoted_item_name: 'Đèn ngủ',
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
      delivery_status: 'confirmed',
      quote_valid_until: null,
      ai_ambiguities: [],
      commercial_risk_flags: [],
      what_if_overrides: null,
      user_notes: null,
      is_reviewed_by_user: true,
      created_at: '2026-11-29T00:00:00Z',
      updated_at: '2026-11-29T00:00:00Z',
    };

    const snap = buildPlanVersionSnapshot({
      userId: 'u-1',
      batch,
      quote,
      evaluation: {
        quoteId: 'q-1',
        cashRequiredToday: 2400000,
        totalKnownCost: 8200000,
        landedCostPerUnit: 82000,
        remainingPayableLater: 5800000,
      },
      existingVersions: [],
    });
    const v1: PlanVersion = {
      id: 'pv-1',
      ...snap,
      created_at: '2026-11-29T01:00:00Z',
    };

    // 1) Mới chốt xong (chưa sửa báo giá gốc) -> hiện gọn v1, ẩn nút v2 & ẩn bảng so sánh
    const freshView = resolveFrozenView([v1], null, quote);
    expect(freshView.liveQuoteModifiedSinceFreeze).toBe(false);
    expect(
      getFrozenPlanPanelVisibility({
        versionsCount: 1,
        liveQuoteModifiedSinceFreeze: freshView.liveQuoteModifiedSinceFreeze,
        previousVersionNumber: null,
      })
    ).toEqual({
      showCreateNewVersionButton: false,
      showVersionSwitcher: false,
      showVersionDiffTable: false,
      showCompactOnly: true,
    });

    // 2) Sửa đơn giá báo giá gốc sau lúc chốt -> nút tạo v2 hiện
    const editedQuote: Quote = { ...quote, unit_price: 85000 };
    const editedView = resolveFrozenView([v1], null, editedQuote);
    expect(editedView.liveQuoteModifiedSinceFreeze).toBe(true);
    expect(
      getFrozenPlanPanelVisibility({
        versionsCount: 1,
        liveQuoteModifiedSinceFreeze: editedView.liveQuoteModifiedSinceFreeze,
        previousVersionNumber: null,
      })
    ).toEqual({
      showCreateNewVersionButton: true,
      showVersionSwitcher: false,
      showVersionDiffTable: false,
      showCompactOnly: false,
    });

    // 3) Sau khi tạo v2 -> hiện bảng so sánh v1 → v2 và thanh chuyển v1/v2
    expect(
      getFrozenPlanPanelVisibility({
        versionsCount: 2,
        liveQuoteModifiedSinceFreeze: false,
        previousVersionNumber: 1,
      })
    ).toEqual({
      showCreateNewVersionButton: false,
      showVersionSwitcher: true,
      showVersionDiffTable: true,
      showCompactOnly: false,
    });
  });

  it('BatchPage & FrozenPlanVersionsPanel gắn đúng logic hiển thị theo sự kiện và nút Báo sự cố', () => {
    const batchPageSrc = fs.readFileSync(
      path.join(root, 'src', 'app', '(workspace)', 'batches', '[id]', 'page.tsx'),
      'utf8'
    );
    const frozenSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'batches', 'FrozenPlanVersionsPanel.tsx'),
      'utf8'
    );

    expect(batchPageSrc).toContain('shouldShowIncidentsPanel');
    expect(batchPageSrc).toContain('Báo sự cố');
    expect(batchPageSrc).toContain('{showIncidentsSection && (');

    expect(frozenSrc).toContain('getFrozenPlanPanelVisibility');
    expect(frozenSrc).toContain('Bản chốt đã lưu (v{activeVersion.version_number})');
    expect(frozenSrc).toContain('visibility.showCreateNewVersionButton');
    expect(frozenSrc).toContain('visibility.showVersionDiffTable');
  });
});
