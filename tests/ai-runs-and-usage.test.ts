import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 0.7 — ai_runs cost logging (no document content) and anonymous usage_events', () => {
  it('defines ai_runs and usage_events in schema.sql without document content columns', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    const aiRuns = catalog.tables['public.ai_runs'];
    expect(aiRuns).toBeDefined();
    expect(aiRuns.rlsEnabled).toBe(true);
    expect(aiRuns.columns.task_type).toBeDefined();
    expect(aiRuns.columns.doc_type).toBeDefined();
    expect(aiRuns.columns.prompt_version).toBeDefined();
    expect(aiRuns.columns.provider).toBeDefined();
    expect(aiRuns.columns.model).toBeDefined();
    expect(aiRuns.columns.input_tokens).toBeDefined();
    expect(aiRuns.columns.output_tokens).toBeDefined();
    expect(aiRuns.columns.total_tokens).toBeDefined();
    expect(aiRuns.columns.cost_usd).toBeDefined();
    expect(aiRuns.columns.latency_ms).toBeDefined();
    expect(aiRuns.columns.file_hash).toBeDefined();
    expect(aiRuns.columns.validation_result).toBeDefined();
    expect(aiRuns.columns.status).toBeDefined();

    // Must NEVER store raw document content in ai_runs
    expect(aiRuns.columns.raw_source_text).toBeUndefined();
    expect(aiRuns.columns.raw_text).toBeUndefined();
    expect(aiRuns.columns.prompt_text).toBeUndefined();
    expect(aiRuns.columns.response_text).toBeUndefined();

    const usageEvents = catalog.tables['public.usage_events'];
    expect(usageEvents).toBeDefined();
    expect(usageEvents.rlsEnabled).toBe(true);
    expect(usageEvents.columns.event_name).toBeDefined();
    expect(usageEvents.columns.duration_ms).toBeDefined();
    expect(usageEvents.columns.metadata).toBeDefined();
    // Truly anonymous: no user_id or email column
    expect(usageEvents.columns.user_id).toBeUndefined();
    expect(usageEvents.columns.email).toBeUndefined();
  });

  it('calculates real token cost accurately and strips sensitive content from ai_runs & usage_events', async () => {
    const telemetry = await import('@/lib/telemetry');

    const cost = telemetry.calculateTokenCostUsd(1500, 500, {
      inputPer1MUsd: 0.15,
      outputPer1MUsd: 0.6,
    });
    // (1500 * 0.15 + 500 * 0.6) / 1,000,000 = (225 + 300) / 1,000,000 = 0.000525
    expect(cost).toBeCloseTo(0.000525, 8);

    const hash1 = telemetry.computeSha256Hex('noi-dung-bao-gia');
    const hash2 = telemetry.computeSha256Hex('noi-dung-bao-gia');
    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[a-f0-9]{64}$/);

    const safeRun = telemetry.buildSafeAiRunRecord({
      userId: 'user-123',
      taskType: 'extract_quote',
      docType: 'supplier_quote',
      promptVersion: 'extract_quote.v1.0.0',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      inputTokens: 1200,
      outputTokens: 300,
      costUsd: 0.00036,
      latencyMs: 840,
      fileHash: hash1,
      validationResult: {
        valid: true,
        error_codes: [],
        // Attempted leak should be stripped
        raw_source_text: 'Báo giá mật 0912345678',
      } as never,
      status: 'succeeded',
      errorCode: null,
    });

    expect(safeRun.total_tokens).toBe(1500);
    expect(JSON.stringify(safeRun)).not.toContain('Báo giá mật');
    expect(JSON.stringify(safeRun)).not.toContain('0912345678');

    const safeMeta = telemetry.sanitizeUsageMetadata({
      source_type: 'text',
      reviewed: true,
      field_count: 6,
      supplier_name: 'Xưởng Bí Mật',
      rawText: 'Nội dung chat riêng tư',
      email: 'a@b.com',
    });
    expect(safeMeta).toEqual({
      source_type: 'text',
      reviewed: true,
      field_count: 6,
    });
  });

  it('respects telemetry_opt_out when recording usage_events', async () => {
    const telemetry = await import('@/lib/telemetry');
    const inserted: unknown[] = [];
    const fakeSb = {
      from(table: string) {
        return {
          async insert(payload: unknown) {
            inserted.push({ table, payload });
            return { error: null };
          },
        };
      },
    };

    await telemetry.recordAnonymousUsageEvent(
      fakeSb as never,
      { eventName: 'quote_saved', durationMs: 4200, metadata: { source_type: 'text' } },
      { telemetry_opt_out: true }
    );
    expect(inserted.length).toBe(0);

    await telemetry.recordAnonymousUsageEvent(
      fakeSb as never,
      { eventName: 'quote_saved', durationMs: 4200, metadata: { source_type: 'text', rawText: 'secret' } },
      { telemetry_opt_out: false }
    );
    expect(inserted.length).toBe(1);
    expect(JSON.stringify(inserted[0])).not.toContain('secret');
  });
});
