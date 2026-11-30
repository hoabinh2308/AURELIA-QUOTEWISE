import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('Phase 0.8 — Env-driven AI quotas (account & system cap, no hardcoded defaults) and signup rate limit', () => {
  it('disables AI with clear message when any required quota, price, model, or API key env variable is missing', async () => {
    const quota = await import('@/lib/ai-quota');

    // Empty env -> disabled
    const missingAll = quota.loadAiQuotaConfig({});
    expect(missingAll.enabled).toBe(false);
    if (!missingAll.enabled) {
      expect(missingAll.userMessage).toContain('tắt');
      expect(missingAll.missingVars.length).toBeGreaterThanOrEqual(4);
    }

    // Missing only system cap -> still disabled (no fallback default number in code!)
    const missingSystemCap = quota.loadAiQuotaConfig({
      GEMINI_API_KEY: 'test-key',
      AI_MODEL: 'gemini-2.5-flash',
      AI_DAILY_USER_CALL_LIMIT: '20',
      AI_PRICE_INPUT_PER_1M_USD: '0.15',
      AI_PRICE_OUTPUT_PER_1M_USD: '0.60',
    });
    expect(missingSystemCap.enabled).toBe(false);

    // Invalid zero or negative limit -> disabled
    const zeroLimit = quota.loadAiQuotaConfig({
      GEMINI_API_KEY: 'test-key',
      AI_MODEL: 'gemini-2.5-flash',
      AI_DAILY_USER_CALL_LIMIT: '0',
      AI_DAILY_SYSTEM_COST_CAP_USD: '5',
      AI_PRICE_INPUT_PER_1M_USD: '0.15',
      AI_PRICE_OUTPUT_PER_1M_USD: '0.60',
    });
    expect(zeroLimit.enabled).toBe(false);

    // Complete valid env -> enabled with exact parsed values
    const valid = quota.loadAiQuotaConfig({
      GEMINI_API_KEY: 'test-key',
      AI_MODEL: 'gemini-2.5-flash',
      AI_DAILY_USER_CALL_LIMIT: '25',
      AI_DAILY_SYSTEM_COST_CAP_USD: '10.5',
      AI_PRICE_INPUT_PER_1M_USD: '0.15',
      AI_PRICE_OUTPUT_PER_1M_USD: '0.60',
    });
    expect(valid.enabled).toBe(true);
    if (valid.enabled) {
      expect(valid.dailyUserCallLimit).toBe(25);
      expect(valid.dailySystemCostCapUsd).toBe(10.5);
      expect(valid.pricing).toEqual({ inputPer1MUsd: 0.15, outputPer1MUsd: 0.6 });
    }
  });

  it('enforces per-user daily succeeded limit (ignoring failed runs) and system-wide daily cost cap', async () => {
    const quota = await import('@/lib/ai-quota');

    function makeQuotaSupabase(opts: {
      userRows: Array<{ status: string }>;
      systemSpendToday: number;
    }) {
      return {
        from(table: string) {
          expect(table).toBe('ai_runs');
          return {
            select() {
              return {
                eq(_c1: string, _v1: string) {
                  return {
                    eq(_c2: string, statusVal: string) {
                      return {
                        async gte() {
                          const matched = opts.userRows.filter((r) => r.status === statusVal);
                          return { count: matched.length, data: matched, error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
        async rpc(fnName: string) {
          expect(fnName).toBe('get_ai_system_spend_today');
          return { data: opts.systemSpendToday, error: null };
        },
      };
    }

    const cfg = {
      enabled: true as const,
      provider: 'gemini' as const,
      apiKey: 'k',
      model: 'gemini-2.5-flash',
      dailyUserCallLimit: 2,
      dailySystemCostCapUsd: 1.0,
      pricing: { inputPer1MUsd: 0.15, outputPer1MUsd: 0.6 },
    };

    // 1 succeeded + 3 failed runs -> failed runs do NOT count against user's limit of 2!
    const retryAfterFail = await quota.checkAiQuotaBeforeCall(
      makeQuotaSupabase({
        userRows: [
          { status: 'succeeded' },
          { status: 'failed' },
          { status: 'failed' },
          { status: 'validation_failed' },
        ],
        systemSpendToday: 0.25,
      }) as never,
      'user-1',
      cfg
    );
    expect(retryAfterFail.allowed).toBe(true);

    // 2 succeeded runs -> hits user limit of 2 -> blocked!
    const hitUserCap = await quota.checkAiQuotaBeforeCall(
      makeQuotaSupabase({
        userRows: [{ status: 'succeeded' }, { status: 'succeeded' }],
        systemSpendToday: 0.25,
      }) as never,
      'user-1',
      cfg
    );
    expect(hitUserCap.allowed).toBe(false);
    expect(hitUserCap.reasonCode).toBe('user_daily_quota_exceeded');

    // User under limit (0 runs) but system spend reached $1.00 cap -> blocked!
    const hitSystemCap = await quota.checkAiQuotaBeforeCall(
      makeQuotaSupabase({
        userRows: [],
        systemSpendToday: 1.0,
      }) as never,
      'user-1',
      cfg
    );
    expect(hitSystemCap.allowed).toBe(false);
    expect(hitSystemCap.reasonCode).toBe('system_daily_cap_exceeded');
  });

  it('enforces env-driven registration rate limit and wires AuthForm register flow through /api/auth/register', async () => {
    const quota = await import('@/lib/ai-quota');

    expect(quota.loadRegisterRateLimitConfig({}).enabled).toBe(false);
    expect(quota.loadRegisterRateLimitConfig({ AUTH_REGISTER_HOURLY_LIMIT: '0' }).enabled).toBe(false);

    const validReg = quota.loadRegisterRateLimitConfig({ AUTH_REGISTER_HOURLY_LIMIT: '5' });
    expect(validReg).toEqual({ enabled: true, maxAttemptsPerHour: 5 });

    // IP hashing never exposes raw IP
    const ipHash = quota.hashClientIdentifier('203.113.10.25');
    expect(ipHash).not.toContain('203.113.10.25');
    expect(ipHash).toMatch(/^[a-f0-9]{64}$/);

    const registerRoutePath = path.join(root, 'src', 'app', 'api', 'auth', 'register', 'route.ts');
    expect(fs.existsSync(registerRoutePath)).toBe(true);

    const authForm = fs.readFileSync(
      path.join(root, 'src', 'components', 'layout', 'AuthForm.tsx'),
      'utf8'
    );
    expect(authForm).toContain('/api/auth/register');
  });
});
