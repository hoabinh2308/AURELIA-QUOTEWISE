import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

function extractStoredZipEntries(zipBytes: Uint8Array): Record<string, string> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries: Record<string, string> = {};
  let offset = 0;

  while (offset + 30 <= zipBytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const fileName = decoder.decode(zipBytes.slice(nameStart, nameStart + nameLen));
    const fileContent = decoder.decode(zipBytes.slice(dataStart, dataStart + compSize));
    entries[fileName] = fileContent;
    offset = dataStart + compSize;
  }

  return entries;
}

describe('Phase 1B.10 — Export comparison & finalized purchase order to real Excel (.xlsx) and printable A4 PDF', () => {
  it('generates a valid PKZIP OOXML .xlsx workbook preserving Vietnamese text and rejecting unfinalized PO exports', async () => {
    const xlsx = await import('@/lib/exports/xlsx-writer');
    const engine = await import('@/lib/economics-engine');

    const batch = {
      id: 'b-exp-1',
      title: 'Đợt áo khoác mùa đông',
      product_name: 'Áo phao siêu nhẹ',
      unit_label: 'cái',
      procurement_mode: 'regular_restock' as const,
      target_quantity: 100,
      usable_inventory: 0,
      expected_selling_price: 350000,
      platform_fee_percent: 12,
      max_deposit_budget: 4500000,
      required_delivery_date: null,
      selected_quote_id: 'q1',
      selection_note: 'Chọn Xưởng Minh Phát vì giao đúng hẹn & có đối chiếu hợp quy',
      status: 'selected' as const,
    };

    const evaluated = engine.evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 100,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: 350000,
        platformFeePercent: 12,
        maxDepositBudget: 4500000,
        requiredDeliveryDate: null,
        weights: { cost: 50, deposit: 30, speed: 20 },
      },
      [
        {
          id: 'q1',
          supplierName: 'Xưởng Minh Phát',
          unitPrice: 60000,
          currency: 'VND',
          quotedUnit: 'cái',
          moq: 100,
          priceTiers: [],
          shippingFee: 520000,
          shippingStatus: 'confirmed',
          vatPercent: 0,
          vatStatus: 'included',
          depositPercent: 70,
          depositBase: 'goods_only',
          estimatedDeliveryDate: '2026-12-10',
          leadTimeDays: 14,
          deliveryStatus: 'confirmed',
          commercialRiskFlags: [],
          isReviewedByUser: true,
        },
      ]
    );

    const compBytes = xlsx.buildComparisonWorkbook({
      batch,
      quotes: [
        {
          id: 'q1',
          supplier_name: 'Xưởng Minh Phát',
          currency: 'VND',
          unit_price: 60000,
          moq: 100,
          price_basis: 'delivered_shop',
          commercial_risk_flags: [],
          ai_ambiguities: [],
          user_notes: 'Đơn thử nghiệm thực tế',
        },
      ],
      results: evaluated,
    });

    // Kiểm tra chữ ký file ZIP PK\x03\x04
    expect(compBytes[0]).toBe(0x50);
    expect(compBytes[1]).toBe(0x4b);

    const zipEntries = extractStoredZipEntries(compBytes);
    expect(zipEntries['[Content_Types].xml']).toContain('spreadsheetml.sheet');
    expect(zipEntries['xl/workbook.xml']).toContain('So sánh phương án');
    expect(zipEntries['xl/worksheets/sheet1.xml']).toContain('Xưởng Minh Phát');
    expect(zipEntries['xl/worksheets/sheet1.xml']).toContain('6520000');

    // Chặn xuất Đơn đặt hàng đã chốt nếu chưa chốt / thiếu plan_versions
    const blockedPo = xlsx.buildFinalizedOrderWorkbook({
      batch: { ...batch, status: 'open', selected_quote_id: null },
      frozenVersion: null,
      commitments: [],
      documents: [],
    });
    expect(blockedPo.ok).toBe(false);

    // Xuất Đơn đặt hàng đã chốt từ bản đóng băng plan_versions
    const frozenPo = xlsx.buildFinalizedOrderWorkbook({
      batch,
      frozenVersion: {
        id: 'pv-1',
        user_id: 'u1',
        batch_id: 'b-exp-1',
        quote_id: 'q1',
        version_number: 1,
        selection_note: batch.selection_note,
        snapshot_quote: {
          supplier_name: 'Xưởng Minh Phát',
          unit_price: 60000,
          currency: 'VND',
          moq: 100,
          shipping_fee: 520000,
          deposit_percent: 70,
          deposit_base: 'goods_only',
          price_basis: 'delivered_shop',
          estimated_delivery_date: '2026-12-10',
        },
        snapshot_assumptions: {
          target_quantity: 100,
          unit_label: 'cái',
        },
        snapshot_evaluation: {
          cashRequiredToday: 4200000,
          totalKnownCost: 6520000,
          landedCostPerUnit: 65200,
          remainingPayableLater: 2320000,
        },
        snapshot_raw_message: 'Báo giá 60k, đã che PII [SĐT_ĐÃ_ẨN]',
        created_at: '2026-11-26T08:00:00Z',
      },
      commitments: [
        {
          id: 'com-confirmed',
          category: 'return_policy',
          title: 'Đổi trả lỗi sản xuất',
          commitment_text: 'Đổi 1-1 trong vòng 7 ngày nếu lỗi đường may',
          source_ref: 'Hợp đồng mục 5',
          confirmed_by_user: true,
        },
        {
          id: 'com-draft-should-exclude',
          category: 'insurance',
          title: 'Bảo hiểm nháp chưa duyệt',
          commitment_text: 'Không được xuất vào PO chính thức',
          source_ref: 'Chat nháp',
          confirmed_by_user: false,
        },
      ],
      documents: [
        {
          id: 'doc-1',
          title: 'Hợp đồng may mặc',
          status: 'reconciled',
          required_before_deposit: true,
        },
      ],
    });

    expect(frozenPo.ok).toBe(true);
    if (frozenPo.ok) {
      const poEntries = extractStoredZipEntries(frozenPo.bytes);
      expect(poEntries['xl/worksheets/sheet1.xml']).toContain('Đơn đặt hàng đã chốt');
      expect(poEntries['xl/worksheets/sheet1.xml']).toContain('Xưởng Minh Phát');
      expect(poEntries['xl/worksheets/sheet2.xml']).toContain('Đổi trả lỗi sản xuất');
      expect(poEntries['xl/worksheets/sheet2.xml']).not.toContain('Không được xuất vào PO chính thức');
    }
  });

  it('builds A4 printable PDF HTML reports for comparison and finalized PO without unfinalized fabrication', async () => {
    const print = await import('@/lib/exports/print-report');

    const blockedHtml = print.buildPrintableFinalizedPoHtml({
      batch: {
        id: 'b1',
        title: 'Đợt test',
        product_name: 'SP &amp; <test>',
        unit_label: 'cái',
        status: 'open',
        selected_quote_id: null,
      },
      frozenVersion: null,
      commitments: [],
      documents: [],
    });
    expect(blockedHtml.ok).toBe(false);

    const compHtml = print.buildPrintableComparisonHtml({
      batch: {
        id: 'b1',
        title: 'Đợt áo thun',
        product_name: 'Áo thun',
        unit_label: 'cái',
      },
      results: [
        {
          quoteId: 'q1',
          supplierName: 'Xưởng <An Toàn>',
          confirmationState: 'confirmed',
          effectiveQuantity: 100,
          appliedUnitPrice: 60000,
          cashRequiredToday: 4200000,
          totalKnownCost: 6520000,
          landedCostPerUnit: 65200,
          remainingPayableLater: 2320000,
          missingItems: [],
        },
      ],
    });

    expect(compHtml).toContain('@page');
    expect(compHtml).toContain('size: A4');
    // Kiểm tra escape XSS
    expect(compHtml).toContain('Xưởng &lt;An Toàn&gt;');
    expect(compHtml).not.toContain('Xưởng <An Toàn>');
  });

  it('wires Excel and A4 PDF export actions into batch detail page', () => {
    const page = fs.readFileSync(path.join(root, 'src/app/(workspace)/batches/[id]/page.tsx'), 'utf8');
    expect(page).toContain('buildComparisonWorkbook');
    expect(page).toContain('buildFinalizedOrderWorkbook');
    expect(page).toContain('buildPrintableComparisonHtml');
    expect(page).toContain('buildPrintableFinalizedPoHtml');
  });
});
