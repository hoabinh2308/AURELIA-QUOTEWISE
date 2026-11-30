import { describe, expect, it } from 'vitest';
import {
  buildBatchProgressRows,
  buildBatchStatusDistribution,
  buildCashDue7DaysSeries,
  buildPriorityQueue,
  buildRecentActivity,
  buildSettledBatchesMarginSeries,
  formatCompactVND,
} from '../src/lib/dashboard-view-model';
import type {
  Batch,
  IncidentRecord,
  PaymentRecord,
  Quote,
  SalesSettlementRecord,
  ShipmentRecord,
  WarehouseReceiptRecord,
} from '../src/types/database';

function makeBatch(overrides: Partial<Batch> = {}): Batch {
  return {
    id: 'b-1',
    user_id: 'u-1',
    title: 'Đợt dây chuyền bạc 925',
    product_name: 'Dây chuyền bạc 925',
    unit_label: 'sợi',
    procurement_mode: 'regular_restock',
    target_quantity: 100,
    usable_inventory: 20,
    expected_selling_price: 290_000,
    platform_fee_percent: 10,
    max_deposit_budget: null,
    required_delivery_date: '2026-12-05',
    weight_cost: 60,
    weight_deposit: 20,
    weight_speed: 20,
    selected_quote_id: 'q-1',
    selection_note: null,
    status: 'selected',
    created_at: '2026-11-20T00:00:00Z',
    updated_at: '2026-11-26T00:00:00Z',
    ...overrides,
  };
}

describe('Dashboard view-model — dữ liệu thật, không số giả', () => {
  it('formatCompactVND rút gọn tiền dễ đọc theo chuẩn Việt Nam', () => {
    expect(formatCompactVND(12_500_000)).toBe('12,5 tr');
    expect(formatCompactVND(1_200_000_000)).toBe('1,2 tỷ');
    expect(formatCompactVND(850_000)).toBe('850 nghìn');
    expect(formatCompactVND(-2_500_000)).toBe('-2,5 tr');
    expect(formatCompactVND(3_000)).toContain('3.000');
  });

  it('trả về hasData = false cho cả 3 biểu đồ khi chưa có dữ liệu thật', () => {
    const cash = buildCashDue7DaysSeries([], '2026-11-26T00:00:00Z');
    const dist = buildBatchStatusDistribution([]);
    const margin = buildSettledBatchesMarginSeries({
      batches: [],
      settlements: [],
      payments: [],
      receipts: [],
      incidents: [],
    });

    expect(cash.hasData).toBe(false);
    expect(cash.totalAmount).toBe(0);
    expect(dist.hasData).toBe(false);
    expect(dist.segments).toEqual([]);
    expect(margin.hasData).toBe(false);
    expect(margin.points).toEqual([]);
  });

  it('buildCashDue7DaysSeries gom đúng các khoản chưa trả đủ trong 7 ngày tới theo từng ngày', () => {
    const payments: PaymentRecord[] = [
      {
        id: 'p-1',
        user_id: 'u-1',
        batch_id: 'b-1',
        quote_id: null,
        document_id: null,
        milestone_label: 'Cọc đợt 1',
        payee_name: 'Xưởng Kim Hoàn',
        due_date: '2026-11-26',
        payable_amount: 10_000_000,
        paid_amount: 4_000_000,
        remaining_amount: 6_000_000,
        currency: 'VND',
        tax_and_fee_scope: 'included',
        tax_and_fee_included_amount: null,
        paid_at: null,
        status: 'partial',
        source_ref: null,
        notes: null,
        created_at: '2026-11-25T00:00:00Z',
        updated_at: '2026-11-25T00:00:00Z',
      },
      {
        id: 'p-paid',
        user_id: 'u-1',
        batch_id: 'b-1',
        quote_id: null,
        document_id: null,
        milestone_label: 'Đã trả xong',
        payee_name: 'Xưởng Kim Hoàn',
        due_date: '2026-11-27',
        payable_amount: 5_000_000,
        paid_amount: 5_000_000,
        remaining_amount: 0,
        currency: 'VND',
        tax_and_fee_scope: 'included',
        tax_and_fee_included_amount: null,
        paid_at: '2026-11-25T00:00:00Z',
        status: 'paid',
        source_ref: null,
        notes: null,
        created_at: '2026-11-25T00:00:00Z',
        updated_at: '2026-11-25T00:00:00Z',
      },
      {
        id: 'p-future',
        user_id: 'u-1',
        batch_id: 'b-1',
        quote_id: null,
        document_id: null,
        milestone_label: 'Ngoài 7 ngày',
        payee_name: 'Xưởng Kim Hoàn',
        due_date: '2026-12-20',
        payable_amount: 8_000_000,
        paid_amount: 0,
        remaining_amount: 8_000_000,
        currency: 'VND',
        tax_and_fee_scope: 'included',
        tax_and_fee_included_amount: null,
        paid_at: null,
        status: 'pending',
        source_ref: null,
        notes: null,
        created_at: '2026-11-25T00:00:00Z',
        updated_at: '2026-11-25T00:00:00Z',
      },
    ];

    const series = buildCashDue7DaysSeries(payments, '2026-11-26T00:00:00Z');
    expect(series.hasData).toBe(true);
    expect(series.totalAmount).toBe(6_000_000);
    expect(series.totalCount).toBe(1);
    expect(series.days).toHaveLength(8);
    expect(series.days[0].amount).toBe(6_000_000);
    expect(series.days[0].shortLabel).toBe('Hôm nay');
  });

  it('buildBatchStatusDistribution tính đúng tỷ trọng các trạng thái đợt nhập', () => {
    const batches = [
      makeBatch({ id: 'b-1', status: 'open' }),
      makeBatch({ id: 'b-2', status: 'negotiating' }),
      makeBatch({ id: 'b-3', status: 'selected' }),
      makeBatch({ id: 'b-4', status: 'selected' }),
    ];
    const dist = buildBatchStatusDistribution(batches);
    expect(dist.hasData).toBe(true);
    expect(dist.total).toBe(4);
    expect(dist.segments).toHaveLength(3);
    expect(dist.segments.find((s) => s.status === 'selected')?.percentage).toBe(50);
  });

  it('buildSettledBatchesMarginSeries chỉ đưa vào lô đã quyết toán có lãi đóng góp xác định', () => {
    const batch = makeBatch({ id: 'b-1', title: 'Đợt nhẫn bạc Ý' });
    const payment: PaymentRecord = {
      id: 'pay-1',
      user_id: 'u-1',
      batch_id: 'b-1',
      quote_id: null,
      document_id: null,
      milestone_label: 'Cọc',
      payee_name: 'Xưởng Bạc',
      due_date: '2026-11-20',
      payable_amount: 2_000_000,
      paid_amount: 2_000_000,
      remaining_amount: 0,
      currency: 'VND',
      tax_and_fee_scope: 'included',
      tax_and_fee_included_amount: null,
      paid_at: '2026-11-20T00:00:00Z',
      status: 'paid',
      source_ref: null,
      notes: null,
      created_at: '2026-11-20T00:00:00Z',
      updated_at: '2026-11-20T00:00:00Z',
    };
    const receipt: WarehouseReceiptRecord = {
      id: 'rec-1',
      user_id: 'u-1',
      batch_id: 'b-1',
      shipment_id: null,
      event_dedup_key: null,
      expected_qty: 50,
      received_qty: 50,
      missing_qty: 0,
      damaged_qty: 0,
      usable_qty: 50,
      confirmed_by_user: true,
      confirmed_by: 'Kho',
      confirmed_at: '2026-11-24T00:00:00Z',
      notes: null,
      created_at: '2026-11-24T00:00:00Z',
      updated_at: '2026-11-24T00:00:00Z',
    };
    const settlement: SalesSettlementRecord = {
      id: 'set-1',
      user_id: 'u-1',
      batch_id: 'b-1',
      order_ref: 'SP-01',
      platform_name: 'Shopee',
      sold_qty: 10,
      customer_paid_amount: 1_000_000,
      platform_subsidy_amount: null,
      settlement_amount: 850_000,
      commission_setting_percent: null,
      commission_displayed_percent: null,
      commission_actual_amount: null,
      ads_cost_amount: null,
      external_ads_cost_amount: 50_000,
      refund_amount: null,
      packaging_cost_amount: 20_000,
      other_selling_cost_amount: null,
      settlement_status: 'settled',
      settled_at: '2026-11-26T00:00:00Z',
      source_ref: null,
      created_at: '2026-11-26T00:00:00Z',
      updated_at: '2026-11-26T00:00:00Z',
    };

    const marginSeries = buildSettledBatchesMarginSeries({
      batches: [batch],
      settlements: [settlement],
      payments: [payment],
      receipts: [receipt],
      incidents: [],
    });

    expect(marginSeries.hasData).toBe(true);
    expect(marginSeries.points).toHaveLength(1);
    // Giá vốn thực = 2.000.000 / 50 = 40.000đ * 10 = 400.000đ. Lãi đóng góp = 850.000 - 400.000 - 50.000 - 20.000 = 380.000đ
    expect(marginSeries.points[0].contributionMargin).toBe(380_000);
  });

  it('buildBatchProgressRows và buildPriorityQueue phản ánh đúng 6 mốc thực tế và việc cần ưu tiên', () => {
    const batch = makeBatch({ id: 'b-1', status: 'selected', selected_quote_id: 'q-1' });
    const quote: Quote = {
      id: 'q-1',
      user_id: 'u-1',
      batch_id: 'b-1',
      supplier_name: 'Xưởng Bạc Hà Nội',
      supplier_contact: null,
      source_type: 'manual',
      raw_source_text: null,
      source_file_path: null,
      source_file_mime: null,
      pii_masked_before_ai: true,
      quoted_item_name: 'Dây chuyền bạc 925',
      quoted_unit: 'sợi',
      unit_price: 90_000,
      moq: 50,
      price_tiers: [],
      shipping_fee: 0,
      shipping_status: 'confirmed',
      vat_percent: 0,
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
      is_reviewed_by_user: false,
      what_if_overrides: null,
      user_notes: null,
      created_at: '2026-11-21T00:00:00Z',
      updated_at: '2026-11-21T00:00:00Z',
    };
    const shipment: ShipmentRecord = {
      id: 's-1',
      user_id: 'u-1',
      batch_id: 'b-1',
      quote_id: 'q-1',
      tracking_code: 'GHN-925',
      carrier_name: 'GHN',
      current_milestone: 'in_transit',
      reported_by: 'GHN',
      handover_proof_ref: null,
      carrier_marked_delivered: false,
      carrier_delivered_at: null,
      completed_at: null,
      notes: null,
      created_at: '2026-11-24T00:00:00Z',
      updated_at: '2026-11-24T00:00:00Z',
    };
    const incident: IncidentRecord = {
      id: 'inc-1',
      user_id: 'u-1',
      batch_id: 'b-1',
      shipment_id: 's-1',
      receipt_id: null,
      plan_version_id: null,
      source_kind: 'shipment',
      title: 'Thiếu 2 hộp nhẫn khi kiểm đếm',
      missing_or_damaged_qty: 2,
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
      created_at: '2026-11-25T10:00:00Z',
      updated_at: '2026-11-25T10:00:00Z',
    };

    const rows = buildBatchProgressRows({
      batches: [batch],
      quotes: [quote],
      payments: [],
      shipments: [shipment],
      receipts: [],
      settlements: [],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].completedSteps).toBe(3); // Báo giá, Chốt xưởng, Giao
    expect(rows[0].steps.find((s) => s.key === 'deposit')?.current).toBe(true);

    const priority = buildPriorityQueue({
      batches: [batch],
      quotes: [quote],
      payments: [],
      shipments: [shipment],
      shipmentEvents: [],
      receipts: [],
      incidents: [incident],
      documents: [],
      commitments: [],
      nowIso: '2026-11-26T00:00:00Z',
    });
    expect(priority.totalCount).toBe(2); // 1 sự cố đang mở + 1 báo giá chưa xác nhận
    expect(priority.items[0].severity).toBe('danger');

    const activity7d = buildRecentActivity({
      batches: [batch],
      quotes: [quote],
      payments: [],
      shipmentEvents: [],
      receipts: [],
      incidents: [incident],
      settlements: [],
      timeframe: '7d',
      nowIso: '2026-11-26T00:00:00Z',
    });
    expect(activity7d.length).toBeGreaterThanOrEqual(2);
    expect(activity7d[0].timestamp >= activity7d[1].timestamp).toBe(true);
  });
});
