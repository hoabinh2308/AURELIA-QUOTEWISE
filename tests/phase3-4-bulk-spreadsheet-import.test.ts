import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createXlsxWorkbook } from '../src/lib/exports/xlsx-writer';
import { parseSpreadsheetBytes } from '../src/lib/imports/spreadsheet-reader';
import {
  mapRowsToBulkQuoteDrafts,
  mapRowsToSalesSettlementDrafts,
} from '../src/lib/imports/bulk-import-mapper';

describe('Phase 3.4 — Nhập hàng loạt Excel (.xlsx) / CSV nhiều mã hàng & file quyết toán có che PII', () => {
  it('Đọc được tệp .xlsx (kể cả tệp từ xlsx-writer) và .csv tiếng Việt giữ nguyên null cho ô trống', async () => {
    const xlsxBytes = createXlsxWorkbook([
      {
        name: 'BaoGia',
        rows: [
          ['Nhà cung cấp', 'Mặt hàng', 'Đơn giá', 'MOQ', 'Tiền tệ', 'Ghi chú'],
          ['Xưởng Thâm Quyến A', 'Áo thun 250g', 45_000, 100, 'VND', 'LH 0912345678 STK 19033445566778'],
          ['Xưởng B', 'Áo khoác gió', null, null, 'CNY', ''],
        ],
      },
    ]);

    const parsedXlsx = await parseSpreadsheetBytes({
      bytes: xlsxBytes,
      fileName: 'bao-gia-hang-loat.xlsx',
    });

    expect(parsedXlsx.format).toBe('xlsx');
    expect(parsedXlsx.rows).toHaveLength(2);
    expect(parsedXlsx.rows[0]['Nhà cung cấp']).toBe('Xưởng Thâm Quyến A');
    expect(parsedXlsx.rows[0]['Đơn giá']).toBe('45000');

    const csvText = 'order_ref,customer_paid_amount,settlement_amount,commission_setting_percent,commission_displayed_percent,commission_actual_amount,ads_cost_amount\nORD-101,37800,,,,,\nORD-102,120000,98200,7,14,16800,5000\n';
    const parsedCsv = await parseSpreadsheetBytes({
      bytes: new TextEncoder().encode(csvText),
      fileName: 'quyet-toan.csv',
    });

    expect(parsedCsv.format).toBe('csv');
    expect(parsedCsv.rows).toHaveLength(2);
    expect(parsedCsv.rows[0].customer_paid_amount).toBe('37800');
    expect(parsedCsv.rows[0].settlement_amount).toBe('');
  });

  it('mapRowsToBulkQuoteDrafts che sạch SĐT/STK trước khi lưu và không tự điền 0 vào ô đơn giá hoặc MOQ bị thiếu', () => {
    const mapped = mapRowsToBulkQuoteDrafts({
      batchId: 'b-1',
      defaultCurrency: 'VND',
      rows: [
        {
          'Nhà cung cấp': 'Xưởng A',
          'Mặt hàng': 'Mã SKU-01',
          'Đơn giá': '60000',
          MOQ: '50',
          'Ghi chú': 'Chuyển về STK 19033445566778 gọi 0912345678',
        },
        {
          'Nhà cung cấp': 'Xưởng B',
          'Mặt hàng': 'Mã SKU-02',
          'Đơn giá': '',
          MOQ: '',
          'Ghi chú': '',
        },
      ],
    });

    expect(mapped.validDrafts).toHaveLength(2);
    expect(mapped.validDrafts[0].unit_price).toBe(60_000);
    expect(mapped.validDrafts[0].user_notes).not.toContain('19033445566778');
    expect(mapped.validDrafts[0].user_notes).not.toContain('0912345678');

    // Ô thiếu đơn giá giữ null (Luật A/C), không điền 0
    expect(mapped.validDrafts[1].unit_price).toBeNull();
    expect(mapped.validDrafts[1].moq).toBeNull();
    expect(mapped.validDrafts[1].warnings.length).toBeGreaterThan(0);
  });

  it('mapRowsToSalesSettlementDrafts tách 3 trường hoa hồng, giữ Chờ quyết toán khi thiếu tiền quyết toán & chặn trùng mã đơn', () => {
    const mapped = mapRowsToSalesSettlementDrafts({
      batchId: 'b-1',
      existingOrderRefs: ['ORD-EXISTING'],
      rows: [
        {
          order_ref: 'ORD-EXISTING',
          customer_paid_amount: '50000',
          settlement_amount: '40000',
        },
        {
          order_ref: 'ORD-CA9-IMP',
          customer_paid_amount: '37800',
          settlement_amount: '',
        },
        {
          order_ref: 'ORD-CA10-IMP',
          customer_paid_amount: '100000',
          platform_subsidy_amount: '20000',
          settlement_amount: '98200',
          commission_setting_percent: '7',
          commission_displayed_percent: '14',
          commission_actual_amount: '16800',
          ads_cost_amount: '5000',
        },
      ],
    });

    expect(mapped.skippedDuplicates).toContain('ORD-EXISTING');
    expect(mapped.validDrafts).toHaveLength(2);
    expect(mapped.validDrafts[0].settlement_amount).toBeNull();
    expect(mapped.validDrafts[0].settlement_status).toBe('pending_settlement');

    expect(mapped.validDrafts[1].commission_setting_percent).toBe(7);
    expect(mapped.validDrafts[1].commission_displayed_percent).toBe(14);
    expect(mapped.validDrafts[1].commission_actual_amount).toBe(16_800);
    expect(mapped.validDrafts[1].ads_cost_amount).toBe(5_000);
    expect(mapped.validDrafts[1].settlement_status).toBe('settled');
  });

  it('Tồn tại BulkSpreadsheetImportModal gắn vào /hop-cho và BatchSettlementsPanel', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/imports/BulkSpreadsheetImportModal.tsx'
    );
    expect(fs.existsSync(modalPath)).toBe(true);

    const hopChoSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(workspace)/hop-cho/page.tsx'),
      'utf8'
    );
    expect(hopChoSrc).toContain('BulkSpreadsheetImportModal');

    const settlementSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/batches/BatchSettlementsPanel.tsx'),
      'utf8'
    );
    expect(settlementSrc).toContain('BulkSpreadsheetImportModal');
  });
});
