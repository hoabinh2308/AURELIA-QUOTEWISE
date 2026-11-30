import { computeSha256Hex, type TokenPricingUsd } from '@/lib/telemetry';

export type AiProviderId = 'gemini' | 'openai_compatible';

export interface EnabledAiQuotaConfig {
  enabled: true;
  provider: AiProviderId;
  apiKey: string;
  baseUrl?: string;
  model: string;
  dailyUserCallLimit: number;
  dailySystemCostCapUsd: number;
  pricing: TokenPricingUsd;
}

export interface DisabledAiQuotaConfig {
  enabled: false;
  reasonCode: 'missing_ai_config';
  missingVars: string[];
  userMessage: string;
}

export type AiQuotaConfig = EnabledAiQuotaConfig | DisabledAiQuotaConfig;

function parseRequiredPositiveNumber(raw: string | undefined): number | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseRequiredNonNegativeNumber(raw: string | undefined): number | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Giai đoạn 0.8: Đọc cấu hình AI và hạn mức từ biến môi trường.
 * TUYỆT ĐỐI KHÔNG đặt số mặc định trong mã; thiếu bất kỳ biến bắt buộc nào thì AI tự tắt kèm thông báo.
 */
export function loadAiQuotaConfig(env: Record<string, string | undefined>): AiQuotaConfig {
  const missingVars: string[] = [];

  const rawProvider = (env.AI_PROVIDER ?? 'gemini').trim().toLowerCase();
  const provider: AiProviderId | null =
    rawProvider === 'gemini' || rawProvider === 'openai_compatible' ? rawProvider : null;
  if (!provider) {
    missingVars.push('AI_PROVIDER');
  }

  const apiKey = (env.AI_API_KEY ?? env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    missingVars.push('AI_API_KEY / GEMINI_API_KEY');
  }

  const model = (env.AI_MODEL ?? '').trim();
  if (!model) {
    missingVars.push('AI_MODEL');
  }

  const dailyUserLimitRaw = parseRequiredPositiveNumber(env.AI_DAILY_USER_CALL_LIMIT);
  const dailyUserCallLimit =
    dailyUserLimitRaw !== null && Number.isInteger(dailyUserLimitRaw)
      ? dailyUserLimitRaw
      : null;
  if (dailyUserCallLimit === null) {
    missingVars.push('AI_DAILY_USER_CALL_LIMIT');
  }

  const dailySystemCostCapUsd = parseRequiredPositiveNumber(env.AI_DAILY_SYSTEM_COST_CAP_USD);
  if (dailySystemCostCapUsd === null) {
    missingVars.push('AI_DAILY_SYSTEM_COST_CAP_USD');
  }

  const inputPer1MUsd = parseRequiredNonNegativeNumber(env.AI_PRICE_INPUT_PER_1M_USD);
  if (inputPer1MUsd === null) {
    missingVars.push('AI_PRICE_INPUT_PER_1M_USD');
  }

  const outputPer1MUsd = parseRequiredNonNegativeNumber(env.AI_PRICE_OUTPUT_PER_1M_USD);
  if (outputPer1MUsd === null) {
    missingVars.push('AI_PRICE_OUTPUT_PER_1M_USD');
  }

  if (
    missingVars.length > 0 ||
    !provider ||
    dailyUserCallLimit === null ||
    dailySystemCostCapUsd === null ||
    inputPer1MUsd === null ||
    outputPer1MUsd === null
  ) {
    return {
      enabled: false,
      reasonCode: 'missing_ai_config',
      missingVars,
      userMessage:
        'Tính năng AI hiện đang tắt do máy chủ chưa cấu hình đầy đủ khóa API hoặc hạn mức chi phí. Bạn hãy nhập thủ công trực tiếp vào biểu mẫu bên phải.',
    };
  }

  return {
    enabled: true,
    provider,
    apiKey,
    baseUrl: env.AI_BASE_URL?.trim() || undefined,
    model,
    dailyUserCallLimit,
    dailySystemCostCapUsd,
    pricing: {
      inputPer1MUsd,
      outputPer1MUsd,
    },
  };
}

export interface QuotaQueryClient {
  from(table: string): {
    select(
      columns: string,
      opts?: { count?: 'exact'; head?: boolean }
    ): {
      eq(col: string, val: string): {
        eq(col2: string, val2: string): {
          gte(
            col3: string,
            val3: string
          ): PromiseLike<{ count: number | null; data: unknown[] | null; error: { message?: string } | null }>;
        };
      };
    };
  };
  rpc(
    fnName: string,
    args: Record<string, unknown>
  ): PromiseLike<{ data: number | string | null; error: { message?: string } | null }>;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reasonCode:
    | 'ok'
    | 'user_daily_quota_exceeded'
    | 'system_daily_cap_exceeded'
    | 'quota_verification_error';
  userMessage: string | null;
}

export function startOfUtcDayIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)).toISOString();
}

export function isMissingDbSchemaObject(
  err: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const code = (err.code ?? '').toUpperCase();
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42883' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

interface InMemoryAiLedger {
  dayKey: string;
  userCounts: Map<string, number>;
  systemSpendUsd: number;
}

const inMemoryAiLedger: InMemoryAiLedger = {
  dayKey: '',
  userCounts: new Map(),
  systemSpendUsd: 0,
};

function ensureInMemoryAiDay(now: Date = new Date()): void {
  const dayKey = startOfUtcDayIso(now);
  if (inMemoryAiLedger.dayKey !== dayKey) {
    inMemoryAiLedger.dayKey = dayKey;
    inMemoryAiLedger.userCounts.clear();
    inMemoryAiLedger.systemSpendUsd = 0;
  }
}

export function recordInMemoryAiSuccess(
  userId: string,
  costUsd: number,
  now: Date = new Date()
): void {
  ensureInMemoryAiDay(now);
  inMemoryAiLedger.userCounts.set(userId, (inMemoryAiLedger.userCounts.get(userId) ?? 0) + 1);
  if (Number.isFinite(costUsd) && costUsd > 0) {
    inMemoryAiLedger.systemSpendUsd += costUsd;
  }
}

const inMemoryRegisterAttempts = new Map<string, number[]>();

export function checkAndRecordInMemoryRegisterAttempt(
  ipHash: string,
  maxAttempts: number,
  windowSeconds: number,
  nowMs: number = Date.now()
): boolean {
  const cutoff = nowMs - Math.max(windowSeconds, 60) * 1000;
  const existing = (inMemoryRegisterAttempts.get(ipHash) ?? []).filter((ts) => ts >= cutoff);
  if (existing.length >= maxAttempts) {
    inMemoryRegisterAttempts.set(ipHash, existing);
    return false;
  }
  existing.push(nowMs);
  inMemoryRegisterAttempts.set(ipHash, existing);
  return true;
}

/**
 * Kiểm tra hạn mức ngày theo tài khoản (chỉ đếm lượt succeeded để thử lại khi lỗi không mất hạn mức)
 * và trần chi phí ngày toàn hệ thống.
 */
export async function checkAiQuotaBeforeCall(
  supabase: QuotaQueryClient,
  userId: string,
  config: EnabledAiQuotaConfig,
  now: Date = new Date()
): Promise<QuotaCheckResult> {
  const sinceIso = startOfUtcDayIso(now);
  ensureInMemoryAiDay(now);

  const userCountRes = await supabase
    .from('ai_runs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'succeeded')
    .gte('created_at', sinceIso);

  let usedCalls = 0;
  if (userCountRes.error) {
    if (!isMissingDbSchemaObject(userCountRes.error)) {
      return {
        allowed: false,
        reasonCode: 'quota_verification_error',
        userMessage:
          'Không kiểm tra được hạn mức AI hiện tại. Bạn có thể nhập thủ công ngay ở biểu mẫu bên phải.',
      };
    }
    usedCalls = inMemoryAiLedger.userCounts.get(userId) ?? 0;
  } else {
    usedCalls =
      typeof userCountRes.count === 'number'
        ? userCountRes.count
        : Array.isArray(userCountRes.data)
        ? userCountRes.data.length
        : 0;
  }

  if (usedCalls >= config.dailyUserCallLimit) {
    return {
      allowed: false,
      reasonCode: 'user_daily_quota_exceeded',
      userMessage:
        'Tài khoản đã dùng hết hạn mức gọi AI trong ngày hôm nay. Bạn vẫn nhập và lưu báo giá thủ công bình thường ở biểu mẫu bên phải.',
    };
  }

  const sysSpendRes = await supabase.rpc('get_ai_system_spend_today', { p_since: sinceIso });
  let systemSpendTodayUsd = 0;
  if (sysSpendRes.error) {
    if (!isMissingDbSchemaObject(sysSpendRes.error)) {
      return {
        allowed: false,
        reasonCode: 'quota_verification_error',
        userMessage:
          'Không kiểm tra được trần ngân sách AI hệ thống. Bạn có thể nhập thủ công ở biểu mẫu bên phải.',
      };
    }
    systemSpendTodayUsd = inMemoryAiLedger.systemSpendUsd;
  } else {
    systemSpendTodayUsd = Number(sysSpendRes.data ?? 0);
  }

  if (!Number.isFinite(systemSpendTodayUsd) || systemSpendTodayUsd >= config.dailySystemCostCapUsd) {
    return {
      allowed: false,
      reasonCode: 'system_daily_cap_exceeded',
      userMessage:
        'Hệ thống đã chạm trần ngân sách AI trong ngày hôm nay. Bạn hãy nhập thủ công trực tiếp vào biểu mẫu bên phải.',
    };
  }

  return {
    allowed: true,
    reasonCode: 'ok',
    userMessage: null,
  };
}

export type RegisterRateLimitConfig =
  | { enabled: true; maxAttemptsPerHour: number }
  | { enabled: false; userMessage: string };

export function loadRegisterRateLimitConfig(
  env: Record<string, string | undefined>
): RegisterRateLimitConfig {
  const raw = parseRequiredPositiveNumber(env.AUTH_REGISTER_HOURLY_LIMIT);
  if (raw === null || !Number.isInteger(raw)) {
    return {
      enabled: false,
      userMessage:
        'Chức năng đăng ký hiện tạm dừng do cấu hình giới hạn tần suất trên máy chủ chưa sẵn sàng. Vui lòng thử lại sau hoặc liên hệ quản trị.',
    };
  }
  return {
    enabled: true,
    maxAttemptsPerHour: raw,
  };
}

export function hashClientIdentifier(rawIdentifier: string): string {
  const normalized = rawIdentifier.trim().toLowerCase() || 'unknown-client';
  return computeSha256Hex(`qw-rate-limit:${normalized}`);
}
