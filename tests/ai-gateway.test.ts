import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

function listTsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listTsFiles(full, acc);
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      acc.push(full);
    }
  }
  return acc;
}

describe('Phase 0.9 — Single provider-agnostic AI gateway, versioned prompts, strict JSON schema, no tools or write access', () => {
  it('restricts direct AI SDK imports exclusively to src/lib/ai/providers/ and routes /api/extract-quote through gateway', () => {
    const srcFiles = listTsFiles(path.join(root, 'src'));
    for (const full of srcFiles) {
      const rel = path.relative(root, full).split(path.sep).join('/');
      const content = fs.readFileSync(full, 'utf8');
      if (content.includes('@google/generative-ai')) {
        expect(rel).toBe('src/lib/ai/providers/gemini-provider.ts');
      }
      // Must never pass tool declarations or function calling to AI models
      if (rel.startsWith('src/lib/ai/')) {
        expect(content).not.toContain('functionDeclarations');
      }
    }

    const routeContent = fs.readFileSync(
      path.join(root, 'src', 'app', 'api', 'extract-quote', 'route.ts'),
      'utf8'
    );
    expect(routeContent).toContain('executeStructuredAiTask');
  });

  it('switches providers (gemini <-> openai_compatible) via env without changing caller code, records versioned prompt & real cost', async () => {
    const { executeStructuredAiTask } = await import('@/lib/ai/gateway');
    const { QUOTE_EXTRACTION_PROMPT } = await import('@/lib/ai/prompts');

    expect(QUOTE_EXTRACTION_PROMPT.version).toMatch(/^extract_quote\.v\d+\.\d+\.\d+$/);

    const recordedRuns: Array<Record<string, unknown>> = [];
    const seenProviderCalls: Array<{ providerId: string; input: Record<string, unknown> }> = [];

    const validQuoteJson = JSON.stringify({
      supplier_name: 'Xưởng Nam Định',
      supplier_contact: null,
      quoted_item_name: 'Áo sơ mi',
      quoted_unit: 'cái',
      unit_price: 65000,
      moq: 100,
      price_tiers: [{ min_qty: 100, unit_price: 65000 }],
      shipping_fee: null,
      shipping_status: 'unconfirmed',
      vat_percent: 8,
      vat_status: 'confirmed',
      deposit_percent: 50,
      deposit_base: 'goods_only',
      estimated_delivery_date: null,
      lead_time_days: 7,
      delivery_status: 'unconfirmed',
      quote_valid_until: null,
      ai_ambiguities: [],
      commercial_risk_flags: [],
    });

    const fakeDb = {
      from(table: string) {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      async gte() {
                        return { count: 0, data: [], error: null };
                      },
                    };
                  },
                };
              },
            };
          },
          async insert(payload: Record<string, unknown>) {
            if (table === 'ai_runs') recordedRuns.push(payload);
            return { error: null };
          },
        };
      },
      async rpc() {
        return { data: 0, error: null };
      },
    };

    const customProviders = {
      gemini: {
        providerId: 'gemini' as const,
        async generateStructuredJson(input: Record<string, unknown>) {
          seenProviderCalls.push({ providerId: 'gemini', input });
          return {
            rawJsonText: validQuoteJson,
            model: String(input.model),
            inputTokens: 1000,
            outputTokens: 250,
          };
        },
      },
      openai_compatible: {
        providerId: 'openai_compatible' as const,
        async generateStructuredJson(input: Record<string, unknown>) {
          seenProviderCalls.push({ providerId: 'openai_compatible', input });
          return {
            rawJsonText: validQuoteJson,
            model: String(input.model),
            inputTokens: 800,
            outputTokens: 200,
          };
        },
      },
    };

    const baseEnv = {
      AI_API_KEY: 'secret-key',
      AI_DAILY_USER_CALL_LIMIT: '10',
      AI_DAILY_SYSTEM_COST_CAP_USD: '5',
      AI_PRICE_INPUT_PER_1M_USD: '0.20',
      AI_PRICE_OUTPUT_PER_1M_USD: '0.80',
    };

    // Call 1: Gemini provider
    const resGemini = await executeStructuredAiTask({
      supabase: fakeDb as never,
      userId: 'u-1',
      prompt: QUOTE_EXTRACTION_PROMPT,
      userText: 'Áo sơ mi 100 cái giá 65k',
      env: { ...baseEnv, AI_PROVIDER: 'gemini', AI_MODEL: 'gemini-2.5-flash' },
      providers: customProviders as never,
    });
    expect(resGemini.ok).toBe(true);

    // Call 2: Switch to openai_compatible only via env
    const resOpenAi = await executeStructuredAiTask({
      supabase: fakeDb as never,
      userId: 'u-1',
      prompt: QUOTE_EXTRACTION_PROMPT,
      userText: 'Áo sơ mi 100 cái giá 65k',
      env: { ...baseEnv, AI_PROVIDER: 'openai_compatible', AI_MODEL: 'gpt-4o-mini' },
      providers: customProviders as never,
    });
    expect(resOpenAi.ok).toBe(true);

    expect(seenProviderCalls.map((c) => c.providerId)).toEqual(['gemini', 'openai_compatible']);
    // Ensure no tools or write handles are ever passed to providers
    for (const call of seenProviderCalls) {
      expect('tools' in call.input).toBe(false);
      expect('supabase' in call.input).toBe(false);
    }

    expect(recordedRuns.length).toBe(2);
    expect(recordedRuns[0].provider).toBe('gemini');
    expect(recordedRuns[0].prompt_version).toBe(QUOTE_EXTRACTION_PROMPT.version);
    // (1000 * 0.20 + 250 * 0.80) / 1,000,000 = 0.0004
    expect(recordedRuns[0].cost_usd).toBeCloseTo(0.0004, 8);
    expect(recordedRuns[1].provider).toBe('openai_compatible');
  });

  it('rejects AI output that violates the JSON schema and records validation_failed in ai_runs', async () => {
    const { executeStructuredAiTask } = await import('@/lib/ai/gateway');
    const { QUOTE_EXTRACTION_PROMPT } = await import('@/lib/ai/prompts');

    const recordedRuns: Array<Record<string, unknown>> = [];
    const fakeDb = {
      from() {
        return {
          select: () => ({ eq: () => ({ eq: () => ({ gte: async () => ({ count: 0, data: [], error: null }) }) }) }),
          insert: async (p: Record<string, unknown>) => {
            recordedRuns.push(p);
            return { error: null };
          },
        };
      },
      rpc: async () => ({ data: 0, error: null }),
    };

    const badProviders = {
      gemini: {
        providerId: 'gemini' as const,
        async generateStructuredJson() {
          return {
            // Invalid: unit_price is a string instead of number|null, shipping_status is invalid enum
            rawJsonText: JSON.stringify({
              supplier_name: 'Xưởng X',
              unit_price: 'sáu mươi nghìn',
              shipping_status: 'free_maybe',
            }),
            model: 'gemini-2.5-flash',
            inputTokens: 500,
            outputTokens: 100,
          };
        },
      },
    };

    const res = await executeStructuredAiTask({
      supabase: fakeDb as never,
      userId: 'u-1',
      prompt: QUOTE_EXTRACTION_PROMPT,
      userText: 'Nội dung thử',
      env: {
        AI_PROVIDER: 'gemini',
        AI_MODEL: 'gemini-2.5-flash',
        AI_API_KEY: 'k',
        AI_DAILY_USER_CALL_LIMIT: '10',
        AI_DAILY_SYSTEM_COST_CAP_USD: '5',
        AI_PRICE_INPUT_PER_1M_USD: '0.1',
        AI_PRICE_OUTPUT_PER_1M_USD: '0.4',
      },
      providers: badProviders as never,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('validation_failed');
    }
    expect(recordedRuns.length).toBe(1);
    expect(recordedRuns[0].status).toBe('validation_failed');
  });
});
