import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';

describe('privacy-sanitizer (sanitizePIIBeforeAI)', () => {
  it('returns empty result safely for empty input', () => {
    expect(sanitizePIIBeforeAI('')).toEqual({
      sanitizedText: '',
      maskedPhoneCount: 0,
      maskedEmailCount: 0,
      maskedBankAccountCount: 0,
    });
  });

  it('masks email addresses accurately', () => {
    const raw = 'Gửi báo giá qua sales.xuong1@supplier-vn.com hoặc cskh@domain.co.uk nhé.';
    const res = sanitizePIIBeforeAI(raw);
    expect(res.maskedEmailCount).toBe(2);
    expect(res.sanitizedText).not.toContain('sales.xuong1@supplier-vn.com');
    expect(res.sanitizedText).not.toContain('cskh@domain.co.uk');
    expect(res.sanitizedText).toContain('[EMAIL_ĐÃ_ẨN]');
  });

  it('masks Vietnamese phone numbers across 0x and +84 formats with separators', () => {
    const raw = 'Zalo 0912 345 678 hoặc gọi +84-389.111.222, hotline phụ 0703444555.';
    const res = sanitizePIIBeforeAI(raw);
    expect(res.maskedPhoneCount).toBe(3);
    expect(res.sanitizedText).not.toContain('0912 345 678');
    expect(res.sanitizedText).not.toContain('389.111.222');
    expect(res.sanitizedText).not.toContain('0703444555');
    expect(res.sanitizedText.match(/\[SĐT_ĐÃ_ẨN\]/g)?.length).toBe(3);
  });

  it('masks bank account numbers with prefix or bank-name suffix', () => {
    const raw =
      'Chuyển cọc vào STK: 19036789123456 Techcombank hoặc 0071000888999 - Ngân hàng Vietcombank nhé.';
    const res = sanitizePIIBeforeAI(raw);
    expect(res.maskedBankAccountCount).toBeGreaterThanOrEqual(2);
    expect(res.sanitizedText).not.toContain('19036789123456');
    expect(res.sanitizedText).not.toContain('0071000888999');
    expect(res.sanitizedText).toContain('[STK_ĐÃ_ẨN]');
  });

  it('preserves commercial figures (prices, quantities, totals) without false positives', () => {
    const raw = 'Đơn hàng 1000 cái, đơn giá 65000 đ, tổng tiền hàng 65000000 đ, cọc 70%, VAT 8%.';
    const res = sanitizePIIBeforeAI(raw);
    expect(res.maskedPhoneCount).toBe(0);
    expect(res.maskedEmailCount).toBe(0);
    expect(res.maskedBankAccountCount).toBe(0);
    expect(res.sanitizedText).toBe(raw);
  });

  it('Q2: che đủ SĐT và số tài khoản trong tin nhắn tiếng Trung có dấu hai chấm toàn chiều rộng', () => {
    const raw = '联系电话：0912345678\n收款账号：19034567890123';
    const res = sanitizePIIBeforeAI(raw);
    expect(res.maskedPhoneCount).toBe(1);
    expect(res.maskedEmailCount).toBe(0);
    expect(res.maskedBankAccountCount).toBe(1);
    expect(res.sanitizedText).not.toContain('0912345678');
    expect(res.sanitizedText).not.toContain('19034567890123');
    expect(res.sanitizedText).toContain('[SĐT_ĐÃ_ẨN]');
    expect(res.sanitizedText).toContain('[STK_ĐÃ_ẨN]');
  });

  it('Q2: che đúng 3 biến thể số tài khoản (dấu : thường, có khoảng trắng, STK có khoảng trắng) và chữ số toàn chiều rộng', () => {
    const v1 = sanitizePIIBeforeAI('收款账号: 19034567890123');
    expect(v1.maskedBankAccountCount).toBe(1);
    expect(v1.sanitizedText).not.toContain('19034567890123');
    expect(v1.sanitizedText).toContain('[STK_ĐÃ_ẨN]');

    const v2 = sanitizePIIBeforeAI('银行账号 6222 0200 1234 5678');
    expect(v2.maskedBankAccountCount).toBe(1);
    expect(v2.sanitizedText).not.toContain('6222');
    expect(v2.sanitizedText).toContain('[STK_ĐÃ_ẨN]');

    const v3 = sanitizePIIBeforeAI('STK: 1903 4567 8901 23');
    expect(v3.maskedBankAccountCount).toBe(1);
    expect(v3.sanitizedText).not.toContain('1903');
    expect(v3.sanitizedText).toContain('[STK_ĐÃ_ẨN]');

    // Chữ số toàn chiều rộng & từ khóa tiếng Trung khác + thuế/CCCD
    const v4 = sanitizePIIBeforeAI(
      '对公账户：１９０３４５６７８９０１２３\n税号：91310000123456789X\n身份证号：310101199001011234'
    );
    expect(v4.maskedBankAccountCount).toBe(1);
    expect(v4.sanitizedText).not.toContain('19034567890123');
    expect(v4.sanitizedText).toContain('[STK_ĐÃ_ẨN]');
    expect(v4.sanitizedText).toContain('[MST_ĐÃ_ẨN]');
    expect(v4.sanitizedText).toContain('[CCCD_ĐÃ_ẨN]');
  });

  it('Q2: lưới an toàn che chuỗi 12-25 chữ số trần nhưng KHÔNG che nhầm vận đơn / đơn hàng / mã vạch / SKU / tracking', () => {
    const tracking = sanitizePIIBeforeAI('运单号：SF1234567890123');
    expect(tracking.maskedBankAccountCount).toBe(0);
    expect(tracking.sanitizedText).toContain('SF1234567890123');
    expect(tracking.sanitizedText).not.toContain('[STK_ĐÃ_ẨN]');

    const safeCodes = sanitizePIIBeforeAI(
      '订单号：2026113012345678 | 条码：6901234567890 | EAN: 8934567890123 | SKU: 123456789012 | mã đơn: 98765432109876 | tracking: 11223344556677'
    );
    expect(safeCodes.maskedBankAccountCount).toBe(0);
    expect(safeCodes.sanitizedText).not.toContain('[STK_ĐÃ_ẨN]');

    const bareAccount = sanitizePIIBeforeAI('Vui lòng chuyển khoản 6222-0200-1234-5678 sớm.');
    expect(bareAccount.maskedBankAccountCount).toBe(1);
    expect(bareAccount.sanitizedText).toContain('[STK_ĐÃ_ẨN]');
    expect(bareAccount.sanitizedText).not.toContain('6222');
  });

  it('Q2: QuoteExtractionDrawer hiển thị bản đã che ở Bản gốc đối chiếu và dùng chung sanitizePIIBeforeAI với API server', () => {
    const root = process.cwd();
    const drawerSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );
    const routeSrc = fs.readFileSync(
      path.join(root, 'src', 'app', 'api', 'extract-quote', 'route.ts'),
      'utf8'
    );
    expect(drawerSrc).toContain('{preview.sanitizedText}');
    expect(drawerSrc).toContain('{sanitizedTranslatedText}');
    expect(routeSrc).toContain("from '@/lib/privacy-sanitizer'");
    expect(routeSrc).toContain('sanitizePIIBeforeAI(rawText)');
  });
});
