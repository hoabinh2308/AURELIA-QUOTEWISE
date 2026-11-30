import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 0.3 — check:no-mock scanner and CI pipeline', () => {
  it('passes check:no-mock on the actual repository and registers script in package.json & CI workflow', async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.scripts['check:no-mock']).toBe('node scripts/check-no-mock.mjs');

    const ciPath = path.join(root, '.github', 'workflows', 'ci.yml');
    expect(fs.existsSync(ciPath)).toBe(true);
    const ciContent = fs.readFileSync(ciPath, 'utf8');
    expect(ciContent).toContain('npm test');
    expect(ciContent).toContain('npm run check:no-mock');

    const scannerModulePath = path.join(root, 'scripts', 'check-no-mock.mjs');
    expect(fs.existsSync(scannerModulePath)).toBe(true);

    const mod = await import('../scripts/check-no-mock.mjs');
    const result = mod.scanWorkspace(root);
    expect(result.violations).toEqual([]);
  });

  it('catches banned mock keywords, user-table SQL inserts, hardcoded numeric arrays, numeric examples, and reasonless allowlist entries', async () => {
    const mod = await import('../scripts/check-no-mock.mjs');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-nomock-'));

    try {
      fs.mkdirSync(path.join(tmp, 'src', 'components'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'supabase', 'migrations'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'tests'), { recursive: true });

      // 1. Test file with numbers MUST be ignored by scanner
      fs.writeFileSync(
        path.join(tmp, 'tests', 'sample.test.ts'),
        'const mockQuote = [100000, 200000, 300000];',
        'utf8'
      );

      // 2. Component with banned keyword + hardcoded numeric array + numeric VD placeholder + em-dash fallback
      fs.writeFileSync(
        path.join(tmp, 'src', 'components', 'BadChart.tsx'),
        `export const CHART_POINTS = [120, 340, 560, 780];
         export const demoMode = true;
         export function Bad() { return <input placeholder="VD: 150000" defaultValue={'—'} />; }`,
        'utf8'
      );

      // 3. Migration inserting into user table
      fs.writeFileSync(
        path.join(tmp, 'supabase', 'migrations', '001_seed.sql'),
        `INSERT INTO public.procurement_batches (title, product_name) VALUES ('Đợt mẫu', 'Áo');`,
        'utf8'
      );

      const res = mod.scanWorkspace(tmp, []);
      expect(res.violations.length).toBeGreaterThanOrEqual(4);
      expect(res.violations.some((v: { rule: string }) => v.rule === 'banned-keyword')).toBe(true);
      expect(res.violations.some((v: { rule: string }) => v.rule === 'user-table-insert')).toBe(true);
      expect(res.violations.some((v: { rule: string }) => v.rule === 'hardcoded-number-array')).toBe(true);
      expect(res.violations.some((v: { rule: string }) => v.rule === 'numeric-example-placeholder')).toBe(true);

      // 4. Allowlist without reason must throw/fail
      expect(() =>
        mod.scanWorkspace(tmp, [{ file: 'src/components/BadChart.tsx', reason: '' }])
      ).toThrow();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
