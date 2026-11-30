import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('Phase 0.1 — Copy fixes, collaborator UI hidden, and empty landing calculator', () => {
  it('removes unshipped Excel promise (or marks it "sắp có") and removes mock receipt numbers on LandingPage', () => {
    const landing = read('src/components/marketing/LandingPage.tsx');

    // If Excel is mentioned, it must explicitly state "sắp có"
    if (/file\s+Excel/i.test(landing)) {
      expect(landing).toMatch(/file\s+Excel[^.\n]*sắp có/i);
    }

    // Must not contain hardcoded sample numbers or RECEIPT_LINES array
    expect(landing).not.toContain('RECEIPT_LINES');
    expect(landing).not.toContain('85.000đ');
    expect(landing).not.toContain('97.800đ');
    expect(landing).not.toContain('6.000đ');
    expect(landing).not.toContain('6.800đ');

    // Quick Look calculator must delegate math to economics-engine
    expect(landing).toContain('calculateQuickLandedCost');
  });

  it('hides "Mời cộng tác viên" across AppShell, Dashboard, Settings, and AuthForm', () => {
    const appShell = read('src/components/layout/AppShell.tsx');
    const dashboard = read('src/app/(workspace)/dashboard/page.tsx');
    const settings = read('src/app/(workspace)/settings/page.tsx');
    const authForm = read('src/components/layout/AuthForm.tsx');

    expect(appShell).not.toContain('Mời cộng tác viên');
    expect(appShell).not.toContain('/settings?tab=team');

    expect(dashboard).not.toContain('Mời cộng tác viên');
    expect(dashboard).not.toContain('/settings?tab=team');

    expect(settings).not.toContain('Mời cộng tác (');
    expect(settings).not.toMatch(/mời cộng tác viên/i);

    expect(authForm).not.toContain('Bạn được mời tham gia cộng tác');
    expect(authForm).not.toContain("'collaborator'");
  });

  it('computes quick landed cost deterministically in economics-engine and returns null when inputs are missing', async () => {
    const engine = await import('@/lib/economics-engine');
    expect(typeof (engine as Record<string, unknown>).calculateQuickLandedCost).toBe('function');

    const calc = (
      engine as unknown as {
        calculateQuickLandedCost: (input: {
          unitPrice: number | null;
          quantity: number | null;
          shippingFee: number | null;
          vatPercent: number | null;
        }) => {
          goodsCost: number;
          shippingCost: number;
          vatCost: number;
          totalLandedCost: number;
          landedCostPerUnit: number;
        } | null;
      }
    ).calculateQuickLandedCost;

    // Missing unitPrice or quantity -> null (never 0)
    expect(calc({ unitPrice: null, quantity: 100, shippingFee: null, vatPercent: null })).toBeNull();
    expect(calc({ unitPrice: 60000, quantity: null, shippingFee: null, vatPercent: null })).toBeNull();
    expect(calc({ unitPrice: 60000, quantity: 0, shippingFee: null, vatPercent: null })).toBeNull();

    // Exact calculation with user-supplied numbers
    const res = calc({ unitPrice: 60000, quantity: 100, shippingFee: 520000, vatPercent: 8 });
    expect(res).not.toBeNull();
    expect(res?.goodsCost).toBe(6000000);
    expect(res?.shippingCost).toBe(520000);
    expect(res?.vatCost).toBe(521600);
    expect(res?.totalLandedCost).toBe(7041600);
    expect(res?.landedCostPerUnit).toBe(70416);
  });
});
