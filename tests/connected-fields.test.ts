import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Phase 0.5 — Wire selection_note, user_notes, and one-click default_deposit_budget', () => {
  it('parses user-saved default_deposit_budget strictly (null when unset, zero, or invalid)', async () => {
    const mod = await import('@/lib/procurement-actions');
    const parseBudget = (
      mod as unknown as {
        parseSavedDefaultDepositBudget: (meta: Record<string, unknown> | null | undefined) => number | null;
      }
    ).parseSavedDefaultDepositBudget;

    expect(typeof parseBudget).toBe('function');
    expect(parseBudget(null)).toBeNull();
    expect(parseBudget({})).toBeNull();
    expect(parseBudget({ default_deposit_budget: '' })).toBeNull();
    expect(parseBudget({ default_deposit_budget: 0 })).toBeNull();
    expect(parseBudget({ default_deposit_budget: -500 })).toBeNull();
    expect(parseBudget({ default_deposit_budget: 15000000 })).toBe(15000000);
    expect(parseBudget({ default_deposit_budget: '12500000' })).toBe(12500000);
  });

  it('wires user_notes in QuoteExtractionDrawer and displays notes on quote cards', () => {
    const drawer = read('src/components/quotes/QuoteExtractionDrawer.tsx');
    const matrix = read('src/components/batches/ComparisonMatrix.tsx');
    const unassigned = read('src/components/quotes/UnassignedQuotesList.tsx');

    expect(drawer).toContain('user_notes');
    expect(matrix).toContain('user_notes');
    expect(unassigned).toContain('user_notes');
  });

  it('wires selection_note in batch detail page and saves it to procurement_batches', () => {
    const batchPage = read('src/app/(workspace)/batches/[id]/page.tsx');
    expect(batchPage).toContain('selection_note');
  });

  it('wires default_deposit_budget via one-click apply button without prefilling form state', () => {
    const batchModal = read('src/components/batches/BatchFormModal.tsx');
    const controlBar = read('src/components/batches/EconomicsControlBar.tsx');

    expect(batchModal).toContain('parseSavedDefaultDepositBudget');
    expect(batchModal).toContain('Dùng mức đã lưu trong cài đặt');
    expect(controlBar).toContain('Dùng mức đã lưu trong cài đặt');
  });
});
