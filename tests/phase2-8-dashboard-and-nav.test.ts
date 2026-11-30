import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeDashboardMetrics } from '../src/lib/dashboard-metrics';

describe('Phase 2.8 — Dashboard mới (bỏ tổng ngân sách cọc), Điều hướng 4 mục & trang Hộp chờ / Quyết toán', () => {
  it('computeDashboardMetrics tính đúng tiền cần chuyển 7 ngày tới, lô chờ giao/nhận, mục cần đối chiếu, chờ xác nhận và lãi đóng góp lô gần nhất', () => {
    const metrics = computeDashboardMetrics({
      nowIso: '2026-11-26T00:00:00Z',
      batches: [
        {
          id: 'b-1',
          title: 'Đợt áo khoác mùa đông',
          product_name: 'Áo khoác',
          unit_label: 'cái',
          procurement_mode: 'regular_restock',
          target_quantity: 100,
          usable_inventory: 0,
          expected_selling_price: 250_000,
          platform_fee_percent: 10,
          max_deposit_budget: null,
          required_delivery_date: null,
          weight_cost: 60,
          weight_deposit: 20,
          weight_speed: 20,
          selected_quote_id: 'q-1',
          selection_note: null,
          status: 'selected',
          created_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-26T00:00:00Z',
          user_id: 'u-1',
        },
      ],
      quotes: [
        {
          id: 'q-1',
          user_id: 'u-1',
          batch_id: 'b-1',
          supplier_name: 'Xưởng A',
          supplier_contact: null,
          quoted_item_name: 'Áo khoác',
          quoted_unit: 'cái',
          conversion_factor: 1,
          currency: 'VND',
          fx_rate: 1,
          fx_rate_date: null,
          fx_rate_source: null,
          price_basis: 'delivered_shop',
          doc_type: 'supplier_quote',
          source_type: 'manual',
          pii_masked_before_ai: true,
          what_if_overrides: null,
          seller_type: 'verified',
          payee_name: null,
          inspection_plan: null,
          unit_price: 40_000,
          moq: 50,
          price_tiers: [],
          deposit_variants: [],
          commercial_risk_flags: [],
          ai_ambiguities: [],
          field_provenance: {},
          prompt_version: null,
          raw_source_text: null,
          translated_text: null,
          source_file_path: null,
          source_file_mime: null,
          shipping_fee: 0,
          shipping_status: 'confirmed',
          vat_percent: 0,
          vat_status: 'included',
          deposit_percent: 50,
          deposit_base: 'goods_only',
          estimated_delivery_date: null,
          lead_time_days: 7,
          delivery_status: 'confirmed',
          quote_valid_until: null,
          is_reviewed_by_user: false, // Đang Chờ xác nhận!
          user_notes: null,
          created_at: '2026-11-21T00:00:00Z',
          updated_at: '2026-11-21T00:00:00Z',
        },
      ],
      payments: [
        {
          id: 'pay-due-soon',
          user_id: 'u-1',
          batch_id: 'b-1',
          quote_id: null,
          document_id: null,
          milestone_label: 'Cọc đợt 2',
          payee_name: 'Xưởng A',
          due_date: '2026-11-30', // Trong 7 ngày tới (26 -> 30/11)
          payable_amount: 5_000_000,
          paid_amount: 2_000_000,
          remaining_amount: 3_000_000,
          currency: 'VND',
          tax_and_fee_scope: 'included',
          tax_and_fee_included_amount: null,
          paid_at: null,
          status: 'partial',
          source_ref: null,
          notes: null,
          created_at: '2026-11-22T00:00:00Z',
          updated_at: '2026-11-22T00:00:00Z',
        },
        {
          id: 'pay-due-later',
          user_id: 'u-1',
          batch_id: 'b-1',
          quote_id: null,
          document_id: null,
          milestone_label: 'Ngoài 7 ngày',
          payee_name: 'Xưởng A',
          due_date: '2026-12-15',
          payable_amount: 10_000_000,
          paid_amount: 0,
          remaining_amount: 10_000_000,
          currency: 'VND',
          tax_and_fee_scope: 'included',
          tax_and_fee_included_amount: null,
          paid_at: null,
          status: 'pending',
          source_ref: null,
          notes: null,
          created_at: '2026-11-22T00:00:00Z',
          updated_at: '2026-11-22T00:00:00Z',
        },
      ],
      shipments: [
        {
          id: 'ship-1',
          user_id: 'u-1',
          batch_id: 'b-1',
          quote_id: null,
          tracking_code: 'GHN-28',
          carrier_name: 'GHN',
          current_milestone: 'carrier_delivered',
          reported_by: 'GHN',
          handover_proof_ref: null,
          carrier_marked_delivered: true,
          carrier_delivered_at: '2026-11-25T10:00:00Z',
          completed_at: null,
          notes: null,
          created_at: '2026-11-23T00:00:00Z',
          updated_at: '2026-11-25T10:00:00Z',
        },
      ],
      shipmentEvents: [],
      receipts: [
        {
          id: 'rec-1',
          user_id: 'u-1',
          batch_id: 'b-1',
          shipment_id: 'ship-1',
          event_dedup_key: 'wh-28',
          expected_qty: 100,
          received_qty: 50,
          missing_qty: 0,
          damaged_qty: 0,
          usable_qty: 50,
          confirmed_by_user: true,
          confirmed_by: 'Kho',
          confirmed_at: '2026-11-25T12:00:00Z',
          notes: null,
          created_at: '2026-11-25T12:00:00Z',
          updated_at: '2026-11-25T12:00:00Z',
        },
      ],
      incidents: [
        {
          id: 'inc-1',
          user_id: 'u-1',
          batch_id: 'b-1',
          shipment_id: 'ship-1',
          receipt_id: null,
          plan_version_id: null,
          source_kind: 'shipment',
          title: 'Kiểm đếm thiếu',
          missing_or_damaged_qty: 5,
          actual_extra_cost: null,
          evidence_file_path: null,
          evidence_video_url: null,
          committed_terms_snapshot: [],
          assignee_name: null,
          carrier_offered_amount: null,
          shop_accepted_amount: null,
          received_compensation_amount: null,
          payout_proof_ref: null,
          status: 'open',
          created_at: '2026-11-25T12:00:00Z',
          updated_at: '2026-11-25T12:00:00Z',
        },
      ],
      documents: [],
      commitments: [],
      settlements: [
        {
          id: 'set-1',
          user_id: 'u-1',
          batch_id: 'b-1',
          order_ref: 'ORD-28',
          platform_name: 'Shopee',
          sold_qty: 1,
          customer_paid_amount: 55_000,
          platform_subsidy_amount: null,
          settlement_amount: 47_000,
          commission_setting_percent: null,
          commission_displayed_percent: null,
          commission_actual_amount: null,
          ads_cost_amount: null,
          external_ads_cost_amount: 3_000,
          refund_amount: null,
          packaging_cost_amount: 1_000,
          other_selling_cost_amount: null,
          settlement_status: 'settled',
          settled_at: '2026-11-26T00:00:00Z',
          source_ref: null,
          created_at: '2026-11-26T00:00:00Z',
          updated_at: '2026-11-26T00:00:00Z',
        },
      ],
    });

    expect(metrics.cashDueNext7DaysTotal).toBe(3_000_000);
    expect(metrics.pendingDeliveryOrReceivingCount).toBe(1);
    expect(metrics.reconciliationNeededCount).toBeGreaterThanOrEqual(1);
    expect(metrics.awaitingConfirmationQuotesCount).toBe(1);
    expect(metrics.latestSettledBatchMargin).not.toBeNull();
    // 2.000.000 đã trả / 50 SP dùng được = 40.000đ giá vốn/SP; 47.000 - 40.000 - 3.000 - 1.000 = 3.000đ (Ca 9!)
    expect(metrics.latestSettledBatchMargin?.contributionMargin).toBe(3_000);
  });

  it('Dashboard bỏ hoàn toàn "Ngân sách cọc quản lý"; AppShell có 3 mục chính Tổng quan, Đợt nhập, Quyết toán; Báo giá chờ tích hợp gọn trong Đợt nhập', () => {
    const dashboardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(workspace)/dashboard/page.tsx'),
      'utf8'
    );
    expect(dashboardSrc).not.toContain('Ngân sách cọc quản lý');
    expect(dashboardSrc).not.toContain('totalDepositBudget');
    expect(dashboardSrc).toContain('Tiền cần chuyển 7 ngày tới');
    expect(dashboardSrc).toContain('Lô chờ giao / chờ nhận');
    expect(dashboardSrc).toContain('Mục cần đối chiếu');
    expect(dashboardSrc).toContain('Chờ xác nhận');
    expect(dashboardSrc).toContain('Lãi đóng góp lô gần nhất');

    const appShellSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/AppShell.tsx'),
      'utf8'
    );
    expect(appShellSrc).toContain("label: 'Tổng quan'");
    expect(appShellSrc).toContain("label: 'Đợt nhập'");
    expect(appShellSrc).toContain("label: 'Quyết toán'");
    expect(appShellSrc).toContain('/cong-viec');
    expect(appShellSrc).toContain('/quyet-toan');

    const workSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(workspace)/cong-viec/page.tsx'),
      'utf8'
    );
    expect(workSrc).toContain('Báo giá chờ');
    expect(workSrc).toContain('UnassignedQuotesList');

    expect(
      fs.existsSync(path.resolve(process.cwd(), 'src/app/(workspace)/hop-cho/page.tsx'))
    ).toBe(true);
    expect(
      fs.existsSync(path.resolve(process.cwd(), 'src/app/(workspace)/quyet-toan/page.tsx'))
    ).toBe(true);
  });
});
