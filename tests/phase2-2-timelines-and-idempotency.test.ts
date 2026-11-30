import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 2.2 — Three independent post-finalize timelines, 0-balance guard & idempotent inventory receipts (Ca 7 & Ca 8)', () => {
  it('Ca nghiệm thu 7: đã trả 187.482.509 đ, còn 0 đ, hàng chưa giao -> không tự đánh dấu đã giao, giữ nguyên thuế phí 17.272.709 đ, ngày hoàn thành và số bán được trống', async () => {
    const engine = await import('@/lib/economics-engine');

    const summary = engine.evaluatePostFinalizeTimelines({
      payments: [
        {
          id: 'pay-1',
          milestoneLabel: 'Tất toán lô hàng (gồm thuế & phí)',
          payeeName: 'Công ty Xưởng Minh Phát',
          payableAmount: 187482509,
          paidAmount: 187482509,
          taxAndFeeScope: 'included',
          taxAndFeeIncludedAmount: 17272709,
          status: 'paid',
        },
      ],
      shipments: [
        {
          id: 'ship-1',
          trackingCode: 'VB-2026-001',
          carrierName: 'Hãng VC Quốc tế',
          currentMilestone: 'in_transit',
          carrierMarkedDelivered: false,
          completedAt: null,
        },
      ],
      shipmentEvents: [],
      receipts: [],
    });

    expect(summary.paymentSummary.totalPayable).toBe(187482509);
    expect(summary.paymentSummary.totalPaid).toBe(187482509);
    expect(summary.paymentSummary.remainingPayable).toBe(0);
    expect(summary.paymentSummary.isFullyPaid).toBe(true);
    expect(summary.paymentSummary.taxAndFeeIncludedTotal).toBe(17272709);
    expect(summary.paymentSummary.taxAndFeeScopes).toContain('included');

    // Quan trọng (Ca 7): Số dư 0 đ KHÔNG tự đánh dấu đã giao!
    expect(summary.isDelivered).toBe(false);
    expect(summary.completedAt).toBeNull();
    expect(summary.sellableInventoryAdded).toBeNull();
  });

  it('Ca nghiệm thu 8: tồn bán được chỉ tăng theo số dùng được đã xác nhận; cùng event_dedup_key gửi lại không tăng lần hai; sửa số phải có lý do', async () => {
    const engine = await import('@/lib/economics-engine');

    // 1. Khóa chống ghi trùng sự kiện vận đơn
    const dupCheck1 = engine.applyShipmentEventIdempotent({
      existingEvents: [
        {
          id: 'ev-1',
          shipmentId: 'ship-1',
          eventDedupKey: 'carrier:VB-01:delivered:2026-11-26',
          eventType: 'carrier_delivered',
        },
      ],
      incomingEvent: {
        shipmentId: 'ship-1',
        eventDedupKey: 'carrier:VB-01:delivered:2026-11-26',
        eventType: 'carrier_delivered',
      },
    });
    expect(dupCheck1.accepted).toBe(false);
    expect(dupCheck1.duplicateBlocked).toBe(true);

    // 2. Chỉ tăng tồn bán được từ receipt ĐÃ xác nhận; nếu 2 receipt trùng dedupKey chỉ tính 1 lần
    const timelineRes = engine.evaluatePostFinalizeTimelines({
      payments: [],
      shipments: [
        {
          id: 'ship-1',
          trackingCode: 'VB-01',
          carrierName: 'Hãng VC',
          currentMilestone: 'warehouse_received',
          carrierMarkedDelivered: true,
          completedAt: '2026-11-26T10:00:00Z',
        },
      ],
      shipmentEvents: [],
      receipts: [
        {
          id: 'rec-1',
          shipmentId: 'ship-1',
          eventDedupKey: 'wh-rec-001',
          expectedQty: 100,
          receivedQty: 98,
          missingQty: 2,
          damagedQty: 3,
          usableQty: 95,
          confirmedByUser: true,
          confirmedAt: '2026-11-26T10:00:00Z',
        },
        {
          id: 'rec-dup',
          shipmentId: 'ship-1',
          eventDedupKey: 'wh-rec-001', // Gửi trùng thông báo -> không được cộng lên 190!
          expectedQty: 100,
          receivedQty: 98,
          missingQty: 2,
          damagedQty: 3,
          usableQty: 95,
          confirmedByUser: true,
          confirmedAt: '2026-11-26T10:01:00Z',
        },
        {
          id: 'rec-unconfirmed',
          shipmentId: 'ship-1',
          eventDedupKey: 'wh-rec-002',
          expectedQty: 50,
          receivedQty: 50,
          missingQty: 0,
          damagedQty: 0,
          usableQty: 50,
          confirmedByUser: false, // Chưa xác nhận -> không tăng tồn bán được
          confirmedAt: null,
        },
      ],
    });

    expect(timelineRes.sellableInventoryAdded).toBe(95);
    expect(timelineRes.duplicateReceiptKeysDetected).toContain('wh-rec-001');
    expect(timelineRes.unconfirmedUsablePendingQty).toBe(50);

    // 3. Kho sửa số dùng được phải kèm lý do rõ ràng
    const missingReason = engine.prepareConfirmedReceiptAdjustment({
      receiptId: 'rec-1',
      previousUsableQty: 95,
      newUsableQty: 93,
      reason: '   ',
    });
    expect(missingReason.ok).toBe(false);

    const validAdj = engine.prepareConfirmedReceiptAdjustment({
      receiptId: 'rec-1',
      previousUsableQty: 95,
      newUsableQty: 93,
      reason: 'Kiểm lại thấy 2 cái bung đường may không bán được',
    });
    expect(validAdj.ok).toBe(true);
    if (validAdj.ok) {
      expect(validAdj.deltaQty).toBe(-2);
    }
  });

  it('wires BatchPostFinalizeTimelinesPanel into batch detail page', () => {
    const panel = fs.readFileSync(
      path.join(root, 'src/components/batches/BatchPostFinalizeTimelinesPanel.tsx'),
      'utf8'
    );
    const page = fs.readFileSync(path.join(root, 'src/app/(workspace)/batches/[id]/page.tsx'), 'utf8');

    expect(panel).toContain('evaluatePostFinalizeTimelines');
    expect(panel).toContain('receipt_adjustments');
    expect(panel).toContain('event_dedup_key');
    expect(page).toContain('BatchPostFinalizeTimelinesPanel');
  });
});
