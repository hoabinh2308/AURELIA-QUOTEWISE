import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extractDefaultsFromLatestBatch,
  sanitizeSellingFeeLinesForBatch,
} from '@/lib/batch-form-defaults';
import type { Batch } from '@/types/database';

const root = process.cwd();

describe('P11 — BatchFormModal: tự điền sẵn thiết lập từ đợt gần nhất của người dùng', () => {
  it('trả về null khi người dùng chưa có đợt nào để giữ nguyên mặc định cũ', () => {
    expect(extractDefaultsFromLatestBatch(null)).toBeNull();
    expect(extractDefaultsFromLatestBatch(undefined)).toBeNull();
  });

  it('tự điền đúng nguồn hàng, tiền tệ, hệ đo (kg/lb, cm/inch), phí sàn %, dự phòng %, chi phí bán khác và KHÔNG điền tên mặt hàng/số lượng/giá bán', () => {
    const latestBatch: Partial<Batch> = {
      id: 'batch-1',
      title: 'Đợt nhập tháng 11',
      product_name: 'Đèn ngủ gốm sứ',
      target_quantity: 200,
      expected_selling_price: 250000,
      origin_country_code: 'US',
      default_currency: 'USD',
      default_weight_unit: 'lb',
      default_length_unit: 'inch',
      platform_fee_percent: 12.5,
      contingency_percent: 5,
      selling_fee_lines: [
        {
          id: 'sf-1',
          label: 'Phí đóng gói chống sốc',
          basis: 'fixed_per_order',
          ratePercent: null,
          fixedAmount: 8000,
          payer: 'shop',
          status: 'confirmed',
        },
        {
          id: 'sf-2',
          label: 'Voucher freeship',
          basis: 'listed_price',
          ratePercent: 3.5,
          fixedAmount: null,
          payer: 'shop',
          status: 'confirmed',
        },
      ],
    };

    const defaults = extractDefaultsFromLatestBatch(latestBatch);
    expect(defaults).not.toBeNull();
    expect(defaults).toEqual({
      originCountry: 'US',
      defaultCurrency: 'USD',
      defaultWeightUnit: 'lb',
      defaultLengthUnit: 'inch',
      platformFeePercent: '12.5',
      contingencyPercent: '5',
      sellingFeeLines: [
        {
          id: 'sf-1',
          label: 'Phí đóng gói chống sốc',
          basis: 'fixed_per_order',
          ratePercent: null,
          fixedAmount: 8000,
          payer: 'shop',
          status: 'confirmed',
        },
        {
          id: 'sf-2',
          label: 'Voucher freeship',
          basis: 'listed_price',
          ratePercent: 3.5,
          fixedAmount: null,
          payer: 'shop',
          status: 'confirmed',
        },
      ],
    });

    // Không chứa các trường không được điền sẵn
    const keys = Object.keys(defaults as object);
    expect(keys).not.toContain('title');
    expect(keys).not.toContain('product_name');
    expect(keys).not.toContain('target_quantity');
    expect(keys).not.toContain('expected_selling_price');

    // Clone độc lập, sửa trên form không làm đổi dữ liệu đợt cũ
    defaults!.sellingFeeLines[0].label = 'Sửa lại';
    expect(latestBatch.selling_fee_lines![0].label).toBe('Phí đóng gói chống sốc');
  });

  it('chuẩn hóa chi phí bán khác khi lưu đợt mới', () => {
    const cleaned = sanitizeSellingFeeLinesForBatch([
      {
        id: 'sf-empty',
        label: '   ',
        basis: 'listed_price',
        ratePercent: 5,
        fixedAmount: null,
        payer: 'shop',
        status: 'confirmed',
      },
      {
        id: 'sf-ok',
        label: '  Hộp carton  ',
        basis: 'fixed_per_order',
        ratePercent: 10,
        fixedAmount: 5000,
        payer: 'shop',
        status: 'confirmed',
      },
    ]);

    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]).toMatchObject({
      id: 'sf-ok',
      label: 'Hộp carton',
      basis: 'fixed_per_order',
      ratePercent: null,
      fixedAmount: 5000,
    });
  });

  it('BatchFormModal đọc từ đợt gần nhất của người dùng, cho phép sửa mọi ô và truyền đủ vào createBatchRecord', () => {
    const src = fs.readFileSync(
      path.join(root, 'src', 'components', 'batches', 'BatchFormModal.tsx'),
      'utf8'
    );

    expect(src).toContain(".from('procurement_batches')");
    expect(src).toContain('extractDefaultsFromLatestBatch');
    expect(src).toContain('sanitizeSellingFeeLinesForBatch');
    expect(src).toContain('platform_fee_percent: parsedPlatformFee');
    expect(src).toContain('contingency_percent: parsedContingency');
    expect(src).toContain('selling_fee_lines:');
    expect(src).toContain('Phí sàn (%)');
    expect(src).toContain('Dự phòng phát sinh (%)');
    expect(src).toContain('Chi phí bán khác');
    // Không tự điền title / product / qty từ latestDefaults
    expect(src).not.toContain('setTitle(latestDefaults');
    expect(src).not.toContain('setProduct(latestDefaults');
    expect(src).not.toContain('setQty(latestDefaults');
  });
});
