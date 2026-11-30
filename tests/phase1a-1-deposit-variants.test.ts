import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Phase 1A.1 — Deposit variants, Cash Required Today, Total Known, Remaining Payable, Cap Delta (Ca 1)', () => {
  it('Ca nghiệm thu 1: 100 × 60.000 đ, cước đầu vào trực tiếp 520.000 đ, cọc 70% phí 1,5% vs cọc 80% phí 1,2%, trần 4.500.000 đ', async () => {
    const engine = await import('@/lib/economics-engine');
    expect(typeof (engine as Record<string, unknown>).evaluateDepositVariants).toBe('function');

    const variants = (
      engine as unknown as {
        evaluateDepositVariants: (input: {
          goodsCost: number | null;
          effectiveQuantity: number;
          shippingCost: number;
          vatCost: number;
          otherKnownCosts?: number;
          maxCashToday: number | null;
          variants: Array<{
            id: string;
            label?: string;
            depositPercent: number | null;
            depositBase: 'goods_only' | 'total_order' | 'unconfirmed';
            buyingAgentFeePercent: number | null;
            collectAgentFeeUpfront?: boolean;
            upfrontOtherCosts?: number | null;
          }>;
        }) => Array<{
          id: string;
          depositAmount: number | null;
          buyingAgentFee: number;
          cashRequiredToday: number | null;
          totalKnownCost: number | null;
          knownCostPerUnit: number | null;
          remainingPayableLater: number | null;
          capDelta: number | null;
          exceedsCap: boolean;
        }>;
      }
    ).evaluateDepositVariants({
      goodsCost: 100 * 60000, // 6,000,000 đ
      effectiveQuantity: 100,
      shippingCost: 520000, // đầu vào trực tiếp, không suy đơn giá
      vatCost: 0,
      maxCashToday: 4500000, // trần chuyển hôm nay 4.500.000 đ
      variants: [
        {
          id: 'v70',
          label: 'Cọc 70%',
          depositPercent: 70,
          depositBase: 'goods_only',
          buyingAgentFeePercent: 1.5,
          collectAgentFeeUpfront: true,
        },
        {
          id: 'v80',
          label: 'Cọc 80%',
          depositPercent: 80,
          depositBase: 'goods_only',
          buyingAgentFeePercent: 1.2,
          collectAgentFeeUpfront: true,
        },
      ],
    });

    expect(variants).toHaveLength(2);

    const [v70, v80] = variants;
    // Mức 70%: cọc 4.200.000 + phí 90.000 = 4.290.000; tổng đã biết 6.610.000; còn trả sau 2.320.000; lệch trần -210.000
    expect(v70.depositAmount).toBe(4200000);
    expect(v70.buyingAgentFee).toBe(90000);
    expect(v70.cashRequiredToday).toBe(4290000);
    expect(v70.totalKnownCost).toBe(6610000);
    expect(v70.knownCostPerUnit).toBe(66100);
    expect(v70.remainingPayableLater).toBe(2320000);
    expect(v70.capDelta).toBe(-210000);
    expect(v70.exceedsCap).toBe(false);

    // Mức 80%: cọc 4.800.000 + phí 72.000 = 4.872.000; vượt trần 372.000; tổng đã biết 6.592.000; còn trả sau 1.720.000
    expect(v80.depositAmount).toBe(4800000);
    expect(v80.buyingAgentFee).toBe(72000);
    expect(v80.cashRequiredToday).toBe(4872000);
    expect(v80.totalKnownCost).toBe(6592000);
    expect(v80.knownCostPerUnit).toBe(65920);
    expect(v80.remainingPayableLater).toBe(1720000);
    expect(v80.capDelta).toBe(372000);
    expect(v80.exceedsCap).toBe(true);
  });

  it('compares extra cash required today vs fee saved between two deposit variants, and computes annualized rate only when daysHeld is provided', async () => {
    const engine = await import('@/lib/economics-engine');
    const compare = (
      engine as unknown as {
        compareDepositVariants: (
          lower: { cashRequiredToday: number | null; totalKnownCost: number | null },
          higher: { cashRequiredToday: number | null; totalKnownCost: number | null },
          daysHeld?: number | null
        ) => {
          extraCashToday: number;
          totalCostSaved: number;
          returnOnExtraCashPercent: number | null;
          annualizedReturnPercent: number | null;
        } | null;
      }
    ).compareDepositVariants;

    expect(typeof compare).toBe('function');

    const withoutDays = compare(
      { cashRequiredToday: 4290000, totalKnownCost: 6610000 },
      { cashRequiredToday: 4872000, totalKnownCost: 6592000 },
      null
    );
    expect(withoutDays).not.toBeNull();
    expect(withoutDays?.extraCashToday).toBe(582000);
    expect(withoutDays?.totalCostSaved).toBe(18000);
    expect(withoutDays?.annualizedReturnPercent).toBeNull();

    const withDays = compare(
      { cashRequiredToday: 4290000, totalKnownCost: 6610000 },
      { cashRequiredToday: 4872000, totalKnownCost: 6592000 },
      15
    );
    expect(withDays?.annualizedReturnPercent).not.toBeNull();
  });

  it('renames max_deposit_budget label to "Số tiền tối đa có thể chuyển hôm nay" and displays central money metrics on ComparisonMatrix', () => {
    const controlBar = read('src/components/batches/EconomicsControlBar.tsx');
    const batchModal = read('src/components/batches/BatchFormModal.tsx');
    const matrix = read('src/components/batches/ComparisonMatrix.tsx');

    expect(controlBar).toContain('Số tiền tối đa có thể chuyển hôm nay');
    expect(batchModal).toContain('Số tiền tối đa có thể chuyển hôm nay');
    expect(matrix).toContain('Phải chuyển hôm nay');
    expect(matrix).toContain('Tổng đã biết');
    expect(matrix).toContain('Còn trả sau');
  });
});
