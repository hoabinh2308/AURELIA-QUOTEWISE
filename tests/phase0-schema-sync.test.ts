import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');
const schemaPath = path.join(root, 'supabase', 'schema.sql');
const migrationsDir = path.join(root, 'supabase', 'migrations');

describe('Phase 0.2 — Migration synchronization with schema.sql and backward compatibility', () => {
  it('builds an identical DB catalog from migrations/*.sql and from supabase/schema.sql', () => {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    expect(migrationFiles.length).toBeGreaterThanOrEqual(2);

    const migrationScripts = migrationFiles.map((f) =>
      fs.readFileSync(path.join(migrationsDir, f), 'utf8')
    );

    const fromSchema = simulateSqlScripts([schemaSql]);
    const fromMigrations = simulateSqlScripts(migrationScripts);

    expect(fromMigrations).toEqual(fromSchema);
  });

  it('does not contain DROP TABLE or user-table INSERT statements in schema.sql or migrations', () => {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    expect(schemaSql).not.toMatch(/\bDROP\s+TABLE\b/i);

    const userTableSeedInsertRegex =
      /\bINSERT\s+INTO\s+(?!storage\.buckets\b)(?!public\.auth_rate_limits\s*\(\s*action_key\s*,\s*ip_hash\s*\)\s*VALUES\s*\(\s*'register'\s*,\s*p_ip_hash\s*\))(?:public\.)?[a-zA-Z0-9_"]+/i;

    for (const file of migrationFiles) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      expect(sql, `${file} must not drop tables`).not.toMatch(/\bDROP\s+TABLE\b/i);
      expect(sql, `${file} must not insert into public tables`).not.toMatch(userTableSeedInsertRegex);
    }

    expect(schemaSql).not.toMatch(userTableSeedInsertRegex);
  });

  it('removes DEFAULT 0 from monetary percentage columns (platform_fee_percent and vat_percent)', () => {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    const batches = catalog.tables['public.procurement_batches'];
    const quotes = catalog.tables['public.supplier_quotes'];

    expect(batches.columns.platform_fee_percent.nullable).toBe(true);
    expect(batches.columns.platform_fee_percent.defaultExpr).toBeNull();

    expect(quotes.columns.vat_percent.nullable).toBe(true);
    expect(quotes.columns.vat_percent.defaultExpr).toBeNull();
  });

  it('keeps backward compatibility for old records (platformFeePercent = 0) while leaving profit null when platformFeePercent is null', async () => {
    const { evaluateBatchQuotes } = await import('@/lib/economics-engine');

    const baseQuote = {
      id: 'q1',
      supplierName: 'Xưởng A',
      unitPrice: 60000,
      quotedUnit: 'cái',
      moq: 50,
      priceTiers: [],
      shippingFee: 200000,
      shippingStatus: 'confirmed' as const,
      vatPercent: null,
      vatStatus: 'included' as const,
      depositPercent: 50,
      depositBase: 'goods_only' as const,
      estimatedDeliveryDate: '2026-12-10',
      leadTimeDays: 5,
      deliveryStatus: 'confirmed' as const,
      commercialRiskFlags: [],
      isReviewedByUser: true,
    };

    // Old record with explicit 0% fee still opens and calculates normally
    const [legacyRes] = evaluateBatchQuotes(
      {
        procurementMode: 'starter_test',
        targetQuantity: 100,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: 120000,
        platformFeePercent: 0,
        maxDepositBudget: null,
        requiredDeliveryDate: '2026-12-15',
        weights: { cost: 35, deposit: 50, speed: 15 },
      },
      [baseQuote]
    );
    expect(legacyRes.netSellingPricePerUnit).toBe(120000);
    expect(legacyRes.unitGrossProfit).toBe(58000);

    // New record with platformFeePercent = null does not guess 0%
    const [nullFeeRes] = evaluateBatchQuotes(
      {
        procurementMode: 'starter_test',
        targetQuantity: 100,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: 120000,
        platformFeePercent: null,
        maxDepositBudget: null,
        requiredDeliveryDate: '2026-12-15',
        weights: { cost: 35, deposit: 50, speed: 15 },
      },
      [baseQuote]
    );
    expect(nullFeeRes.netSellingPricePerUnit).toBeNull();
    expect(nullFeeRes.unitGrossProfit).toBeNull();
  });
});
