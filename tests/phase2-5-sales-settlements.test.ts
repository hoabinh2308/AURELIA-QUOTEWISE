import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateSalesSettlements,
  evaluateSellingFeeLines,
} from '../src/lib/economics-engine';

describe('Phase 2.5 — Phía bán, dòng phí bán & bảng sales_settlements (Ca 9, Ca 10)', () => {
  it('Migration và schema.sql phải có bảng sales_settlements đồng bộ với đầy đủ 3 trường hoa hồng tách riêng', () => {
    const schema = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    const mig = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261126000600_phase2_sales_settlements.sql'
      ),
      'utf8'
    );

    for (const sql of [schema, mig]) {
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.sales_settlements');
      expect(sql).toContain('customer_paid_amount');
      expect(sql).toContain('platform_subsidy_amount');
      expect(sql).toContain('settlement_amount');
      expect(sql).toContain('commission_setting_percent');
      expect(sql).toContain('commission_displayed_percent');
      expect(sql).toContain('commission_actual_amount');
      expect(sql).toContain('ads_cost_amount');
      expect(sql).toContain('refund_amount');
      expect(sql).toContain('settlement_status');
      expect(sql).toContain('ROW LEVEL SECURITY');
    }
  });

  it('Ca nghiệm thu 9 (nửa đầu): chỉ có tiền khách trả 37.800 đ, chưa có tiền quyết toán -> ghi vào khách trả, hiện "Chờ quyết toán" và không suy ra lãi', () => {
    const res = evaluateSalesSettlements([
      {
        id: 'ord-ca9',
        orderRef: 'ORD-CA9-01',
        customerPaidAmount: 37_800,
        platformSubsidyAmount: null,
        settlementAmount: null,
        commissionSettingPercent: null,
        commissionDisplayedPercent: null,
        commissionActualAmount: null,
        adsCostAmount: null,
        externalAdsCostAmount: null,
        refundAmount: null,
        packagingCostAmount: null,
        otherSellingCostAmount: null,
      },
    ]);

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].customerPaidAmount).toBe(37_800);
    expect(res.rows[0].settlementAmount).toBeNull();
    expect(res.rows[0].displayStatus).toBe('Chờ quyết toán');
    expect(res.rows[0].canInferProfit).toBe(false);
    expect(res.pendingSettlementCount).toBe(1);
    expect(res.settledCount).toBe(0);
    expect(res.totalSettledAmount).toBe(0);
  });

  it('Ca nghiệm thu 10: hoa hồng cài 7%, hiển thị 14%, thực trừ tách 3 trường riêng; quảng cáo và hoa hồng trên cùng đơn mỗi khoản trừ đúng 1 lần', () => {
    const res = evaluateSalesSettlements([
      {
        id: 'ord-ca10',
        orderRef: 'ORD-CA10-01',
        customerPaidAmount: 100_000,
        platformSubsidyAmount: 20_000,
        settlementAmount: 98_200,
        commissionSettingPercent: 7,
        commissionDisplayedPercent: 14,
        commissionActualAmount: 16_800,
        adsCostAmount: 5_000,
        externalAdsCostAmount: null,
        refundAmount: null,
        packagingCostAmount: null,
        otherSellingCostAmount: null,
      },
    ]);

    const row = res.rows[0];
    expect(row.commissionSettingPercent).toBe(7);
    expect(row.commissionDisplayedPercent).toBe(14);
    expect(row.commissionActualAmount).toBe(16_800);
    expect(row.adsCostAmount).toBe(5_000);
    // 16.800 + 5.000 = 21.800 (mỗi khoản trừ đúng 1 lần, không nhân đôi = 43.600)
    expect(row.totalSingleCountedPlatformDeductions).toBe(21_800);
    expect(row.impliedGrossBeforeSingleDeductions).toBe(120_000);
    expect(res.totalCommissionActual).toBe(16_800);
    expect(res.totalPlatformAds).toBe(5_000);
    expect(res.totalSingleCountedPlatformDeductions).toBe(21_800);
    expect(res.settledCount).toBe(1);
  });

  it('Dòng phí bán chỉ cộng % cùng cơ sở tính, tách bên chịu & nguồn trên giao diện', () => {
    const feeRes = evaluateSellingFeeLines({
      listedPrice: 200_000,
      customerPaid: 180_000,
      settlementAmount: 150_000,
      lines: [
        { id: 'f1', label: 'Phí cố định sàn', basis: 'listed_price', ratePercent: 4, payer: 'shop', sourceRef: 'Biểu phí T11' },
        { id: 'f2', label: 'Freeship Xtra', basis: 'listed_price', ratePercent: 6, payer: 'shop', sourceRef: 'Biểu phí T11' },
        { id: 'f3', label: 'Phí thanh toán', basis: 'customer_paid', ratePercent: 5, payer: 'shop', sourceRef: 'Sao kê' },
        { id: 'f4', label: 'Phí người mua trả', basis: 'listed_price', ratePercent: 3, payer: 'customer' },
      ],
    });

    expect(feeRes.groupedPercentByBasis.listed_price).toBe(10);
    expect(feeRes.groupedPercentByBasis.customer_paid).toBe(5);
    expect(feeRes.totalShopSellingFee).toBe(200_000 * 0.1 + 180_000 * 0.05);

    const econSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/batches/EconomicsControlBar.tsx'),
      'utf8'
    );
    expect(econSrc).toContain('Bên chịu');
    expect(econSrc).toContain('sourceRef');

    const panelPath = path.resolve(
      process.cwd(),
      'src/components/batches/BatchSettlementsPanel.tsx'
    );
    expect(fs.existsSync(panelPath)).toBe(true);
    const panelSrc = fs.readFileSync(panelPath, 'utf8');
    expect(panelSrc).toContain('commission_setting_percent');
    expect(panelSrc).toContain('commission_displayed_percent');
    expect(panelSrc).toContain('commission_actual_amount');
    expect(panelSrc).toContain('Chờ quyết toán');
  });
});
