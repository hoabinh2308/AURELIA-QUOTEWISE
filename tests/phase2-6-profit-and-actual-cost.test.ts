import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  calculateActualUnitCostAndVariance,
  calculateContributionMargin,
  calculateExpectedReturnAdjustedProfit,
} from '../src/lib/economics-engine';

describe('Phase 2.6 — Lãi đóng góp, lãi kỳ vọng sau hoàn & giá vốn thực tế so dự toán (Ca 9)', () => {
  it('Ca nghiệm thu 9 (nửa sau): quyết toán 47.000, giá vốn 40.000, quảng cáo 3.000, bao bì 1.000 -> lãi đóng góp 3.000', () => {
    const res = calculateContributionMargin({
      settlementAmount: 47_000,
      cogs: 40_000,
      externalAdsCost: 3_000,
      packagingCost: 1_000,
      otherSellingCost: null,
    });

    expect(res.contributionMargin).toBe(3_000);
    expect(res.statusLabel).toBe('Đã tính lãi đóng góp');
    expect(res.unenteredOptionalFields).toContain('Chi phí khác');
  });

  it('Chưa có tiền quyết toán thì calculateContributionMargin trả null với trạng thái "Chờ quyết toán"', () => {
    const res = calculateContributionMargin({
      settlementAmount: null,
      cogs: 40_000,
      externalAdsCost: 3_000,
      packagingCost: 1_000,
    });

    expect(res.contributionMargin).toBeNull();
    expect(res.statusLabel).toBe('Chờ quyết toán');
    expect(res.missingFields).toContain('Tiền quyết toán');
  });

  it('Lãi kỳ vọng theo tỷ lệ hoàn: không đặt mặc định r; có đủ số do shop nhập mới tính đúng công thức Mục 8.1', () => {
    // Thiếu tỷ lệ hoàn -> bắt buộc null kèm câu hỏi
    const missingReturnRate = calculateExpectedReturnAdjustedProfit({
      contributionMargin: 30_000,
      returnRatePercent: null,
      returnCostPerOrder: 18_000,
      resellableRatePercent: 60,
      unitCost: 80_000,
    });
    expect(missingReturnRate.expectedProfit).toBeNull();
    expect(missingReturnRate.question).toBeTruthy();

    // Đủ số: contributionMargin=30_000, r=10% (0.1), returnCost=18_000, resellable=50% (0.5), unitCost=80_000
    // (1 - 0.1) * 30_000 - 0.1 * (18_000 + (1 - 0.5) * 80_000)
    // = 27_000 - 0.1 * (18_000 + 40_000) = 27_000 - 5_800 = 21_200
    const computed = calculateExpectedReturnAdjustedProfit({
      contributionMargin: 30_000,
      returnRatePercent: 10,
      returnCostPerOrder: 18_000,
      resellableRatePercent: 50,
      unitCost: 80_000,
    });
    expect(computed.expectedProfit).toBe(21_200);
    expect(computed.question).toBeNull();
  });

  it('Giá vốn thực tế chia cho số bán được (đã trừ thiếu và lỗi) từ phiếu kho đã xác nhận & so dự toán plan_versions', () => {
    // Đặt 100, kho chỉ xác nhận dùng được 80 (thiếu/lỗi 20); chi phí thực đã xác nhận 9.600.000 -> 120.000/sp (không chia 100 = 96.000!)
    const comparison = calculateActualUnitCostAndVariance({
      confirmedPaidTotal: 9_800_000,
      remainingUnpaidTotal: 400_000,
      incidentExtraCostTotal: 200_000,
      verifiedReceivedCompensationTotal: 400_000, // 9.8M + 200k - 400k = 9.6M thực tế đã xác nhận
      allocatedConsolidatedFreightTotal: 0,
      sellableUnitsFromConfirmedReceipts: 80,
      budgetedTotalKnown: 9_000_000,
      budgetedUnitCostMin: 90_000,
      budgetedUnitCostMax: 95_000,
    });

    expect(comparison.confirmedActualTotalCost).toBe(9_600_000);
    expect(comparison.estimatedRemainingTotalCost).toBe(400_000);
    expect(comparison.actualConfirmedUnitCost).toBe(120_000);
    expect(comparison.actualProjectedUnitCost).toBe(125_000);
    expect(comparison.unitCostVarianceFromMaxBudget).toBe(25_000);
    expect(comparison.totalCostVarianceFromBudget).toBe(600_000);
    expect(comparison.varianceStatus).toBe('over_budget');

    // Khi chưa có số bán được (0 hoặc null) -> trả null, không chia cho 0 hay dùng số đặt hàng
    const noSellable = calculateActualUnitCostAndVariance({
      confirmedPaidTotal: 5_000_000,
      remainingUnpaidTotal: 0,
      incidentExtraCostTotal: 0,
      verifiedReceivedCompensationTotal: 0,
      allocatedConsolidatedFreightTotal: 0,
      sellableUnitsFromConfirmedReceipts: 0,
      budgetedTotalKnown: 5_000_000,
      budgetedUnitCostMin: 50_000,
      budgetedUnitCostMax: 50_000,
    });
    expect(noSellable.actualConfirmedUnitCost).toBeNull();
    expect(noSellable.question).toBeTruthy();

    // Giao diện BatchSettlementsPanel hiển thị đầy đủ các mục 2.6
    const panelSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/batches/BatchSettlementsPanel.tsx'),
      'utf8'
    );
    expect(panelSrc).toContain('calculateContributionMargin');
    expect(panelSrc).toContain('calculateExpectedReturnAdjustedProfit');
    expect(panelSrc).toContain('calculateActualUnitCostAndVariance');
  });
});
