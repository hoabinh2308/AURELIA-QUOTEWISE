import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ABNORMAL_CNY_FX_WARNING,
  checkAbnormalFxRate,
  parseLocaleNumber,
} from '@/lib/parse-locale-number';
import { convertForeignCurrencyToVnd, evaluateBatchQuotes } from '@/lib/economics-engine';
import { getBlockingCostFieldWarnings, partitionProvenanceQueue } from '@/lib/quote-review-queue';

describe('Q1 — parseLocaleNumber & kiểm tra tỷ giá bất thường', () => {
  it('đọc đúng >= 10 ca định dạng số (dấu phẩy, dấu chấm, phân cách nghìn, thập phân, khoảng trắng, rỗng)', () => {
    expect(parseLocaleNumber('3,550')).toBe(3550);
    expect(parseLocaleNumber('3.550')).toBe(3550);
    expect(parseLocaleNumber('3550')).toBe(3550);
    expect(parseLocaleNumber('3,55')).toBe(3.55);
    expect(parseLocaleNumber('18.5')).toBe(18.5);
    expect(parseLocaleNumber('1,234,567')).toBe(1234567);
    expect(parseLocaleNumber('1.234.567,5')).toBe(1234567.5);
    expect(parseLocaleNumber('0,500')).toBe(0.5);
    expect(parseLocaleNumber(' 70.000 ')).toBe(70000);
    expect(parseLocaleNumber('')).toBeNull();
    expect(parseLocaleNumber('   ')).toBeNull();
    expect(parseLocaleNumber('3,5')).toBe(3.5);
    expect(parseLocaleNumber('1,234,567.5')).toBe(1234567.5);
    expect(parseLocaleNumber('1.234.567')).toBe(1234567);
    expect(parseLocaleNumber('-3,550')).toBe(-3550);
    expect(parseLocaleNumber('abc')).toBeNull();
  });

  it('cảnh báo vàng khi tỷ giá CNY < 500 hoặc > 10000 và bỏ qua tiền tệ chưa có tỷ giá mặc định', () => {
    const low = checkAbnormalFxRate('CNY', parseLocaleNumber('3,5'));
    expect(low.isAbnormal).toBe(true);
    expect(low.message).toBe(ABNORMAL_CNY_FX_WARNING);

    const high = checkAbnormalFxRate('CNY', parseLocaleNumber('15,000'));
    expect(high.isAbnormal).toBe(true);
    expect(high.message).toBe(ABNORMAL_CNY_FX_WARNING);

    expect(checkAbnormalFxRate('CNY', parseLocaleNumber('3,550')).isAbnormal).toBe(false);
    expect(checkAbnormalFxRate('CNY', 500).isAbnormal).toBe(false);
    expect(checkAbnormalFxRate('CNY', 10000).isAbnormal).toBe(false);

    // Các tiền tệ khác không có tỷ giá mặc định trong code -> bỏ qua
    expect(checkAbnormalFxRate('USD', 3.5).isAbnormal).toBe(false);
    expect(checkAbnormalFxRate('VND', 1).isAbnormal).toBe(false);
  });

  it('hồi quy Q1: đơn giá CNY 18.5 với tỷ giá "3,550" cho giá vốn ~65.675đ (trước dự phòng) và ~68.959đ / vốn tối đa ~10.343.813đ (dự phòng 5%, 150 cái)', () => {
    const unitPrice = parseLocaleNumber('18.5');
    const fxRate = parseLocaleNumber('3,550');

    expect(unitPrice).toBe(18.5);
    expect(fxRate).toBe(3550);

    // 1. Xem trước quy đổi trong form
    const preview = convertForeignCurrencyToVnd({
      amount: unitPrice,
      currency: 'CNY',
      fxRate,
    });
    expect(preview.baseVnd).toBeCloseTo(65675, 2);

    // 2. Sau khi lưu và đưa vào economics-engine (150 cái, dự phòng 5%)
    const [result] = evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 150,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: null,
        platformFeePercent: null,
        contingencyPercent: 5,
        maxDepositBudget: null,
        requiredDeliveryDate: null,
        weights: { cost: 60, deposit: 20, speed: 20 },
      },
      [
        {
          id: 'q-cny-reg',
          supplierName: 'Xưởng CNY Hồi Quy',
          quotedUnit: 'cái',
          currency: 'CNY',
          fxRate,
          unitPrice,
          moq: 100,
          priceTiers: [],
          shippingFee: 0,
          shippingStatus: 'included',
          vatPercent: 0,
          vatStatus: 'included',
          depositPercent: null,
          depositBase: 'unconfirmed',
          estimatedDeliveryDate: null,
          leadTimeDays: null,
          deliveryStatus: 'unconfirmed',
          commercialRiskFlags: [],
          isReviewedByUser: true,
        },
      ]
    );

    expect(result.landedCostPerUnit).toBeCloseTo(65675, 2);
    expect(result.landedCostRange?.confirmedPerUnit).toBeCloseTo(65675, 2);
    expect(result.landedCostRange?.upperBoundPerUnit).toBeCloseTo(68958.75, 2);
    expect(Math.round(result.landedCostRange?.upperBoundPerUnit ?? 0)).toBe(68959);
    expect(Math.round(result.landedCostRange?.upperBoundTotal ?? 0)).toBe(10343813);
  });

  it('tỷ giá CNY bất thường (3,5) bị chặn khỏi hàng đợi/phép tính khi chưa xác nhận và được nối vào QuoteExtractionDrawer + EconomicsControlBar', () => {
    const form = {
      currency: 'CNY',
      unit_price: '18.5',
      moq: '100',
      fx_rate: '3,5',
      shipping_status: 'included' as const,
      shipping_fee: '',
      vat_status: 'included' as const,
      vat_percent: '',
    };

    const warnings = getBlockingCostFieldWarnings(form, {});
    expect(warnings.some((w) => w.field === 'fx_rate' && w.reason === 'abnormal_unconfirmed')).toBe(
      true
    );

    const queue = partitionProvenanceQueue({}, form);
    expect(queue.actionItems.some((item) => item.field === 'fx_rate')).toBe(true);

    const root = process.cwd();
    const drawerSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );
    const controlBarSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'batches', 'EconomicsControlBar.tsx'),
      'utf8'
    );
    expect(drawerSrc).toContain('parseLocaleNumber');
    expect(drawerSrc).toContain('checkAbnormalFxRate');
    expect(controlBarSrc).toContain('parseLocaleNumber');
  });
});
