import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 2.3 — Alert "Hãng đã giao nhưng kho nhận 0" opening reconciliation with tracking_code & shipment_id (Ca 8)', () => {
  it('flags carrier_delivered_warehouse_zero when carrier delivered event exists and warehouse received 0, attaching shipmentId and trackingCode', async () => {
    const engine = await import('@/lib/economics-engine');

    const alerts = engine.detectCarrierDeliveredWarehouseZeroDiscrepancies({
      shipments: [
        {
          id: 'ship-88',
          trackingCode: 'VTP-998877',
          carrierName: 'Hãng VC Biển Xanh',
          currentMilestone: 'carrier_delivered',
          carrierMarkedDelivered: true,
        },
        {
          id: 'ship-ok',
          trackingCode: 'VTP-112233',
          carrierName: 'Hãng VC Biển Xanh',
          currentMilestone: 'warehouse_received',
          carrierMarkedDelivered: true,
        },
      ],
      shipmentEvents: [
        {
          shipmentId: 'ship-88',
          eventDedupKey: 'carrier-dlv-88',
          eventType: 'carrier_delivered',
        },
      ],
      receipts: [
        // ship-88 chưa có phiếu nhận hoặc kho nhận = 0
        {
          id: 'rec-88',
          shipmentId: 'ship-88',
          expectedQty: 200,
          receivedQty: 0,
          missingQty: 200,
          damagedQty: 0,
          usableQty: 0,
          confirmedByUser: true,
        },
        // ship-ok kho nhận 50 -> không báo cảnh báo
        {
          id: 'rec-ok',
          shipmentId: 'ship-ok',
          expectedQty: 50,
          receivedQty: 50,
          missingQty: 0,
          damagedQty: 0,
          usableQty: 50,
          confirmedByUser: true,
        },
      ],
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].shipmentId).toBe('ship-88');
    expect(alerts[0].trackingCode).toBe('VTP-998877');
    expect(alerts[0].message.toLowerCase()).toContain('kho');
    expect(alerts[0].message).toContain('0');
    expect(alerts[0].defaultIncidentDraft.shipmentId).toBe('ship-88');
    expect(alerts[0].defaultIncidentDraft.title).toContain('VTP-998877');
  });

  it('wires open-reconciliation handler linking tracking_code & shipment_id in panel & batch page', () => {
    const panel = fs.readFileSync(
      path.join(root, 'src/components/batches/BatchPostFinalizeTimelinesPanel.tsx'),
      'utf8'
    );
    const page = fs.readFileSync(path.join(root, 'src/app/(workspace)/batches/[id]/page.tsx'), 'utf8');

    expect(panel).toContain('onOpenDisputeForShipment');
    expect(page).toContain('onOpenDisputeForShipment');
    expect(page).toContain('detectCarrierDeliveredWarehouseZeroDiscrepancies');
  });
});
