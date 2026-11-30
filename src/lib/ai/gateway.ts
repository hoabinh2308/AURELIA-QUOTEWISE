import {
  checkAiQuotaBeforeCall,
  loadAiQuotaConfig,
  recordInMemoryAiSuccess,
  type AiProviderId,
  type QuotaQueryClient,
} from '@/lib/ai-quota';
import type { VersionedPromptDefinition } from '@/lib/ai/prompts';
import { geminiProvider } from '@/lib/ai/providers/gemini-provider';
import { openAiCompatibleProvider } from '@/lib/ai/providers/openai-compatible-provider';
import type { AiProviderClient } from '@/lib/ai/providers/types';
import { validateJsonAgainstSchema } from '@/lib/ai/schema';
import {
  buildSafeAiRunRecord,
  calculateTokenCostUsd,
  computeSha256Hex,
} from '@/lib/telemetry';

export interface AiGatewayDbClient extends QuotaQueryClient {
  from(table: string): QuotaQueryClient['from'] extends (t: string) => infer R
    ? R & {
        insert(payload: Record<string, unknown>): PromiseLike<{ error: unknown }>;
      }
    : never;
}

export type ProviderRegistry = Partial<Record<AiProviderId, AiProviderClient>>;

export const DEFAULT_PROVIDERS: Record<AiProviderId, AiProviderClient> = {
  gemini: geminiProvider,
  openai_compatible: openAiCompatibleProvider,
};

export interface ExecuteAiTaskParams<TOutput> {
  supabase: AiGatewayDbClient;
  userId: string;
  prompt: VersionedPromptDefinition<TOutput>;
  userText: string;
  file?: {
    base64: string;
    mimeType: string;
  };
  env?: Record<string, string | undefined>;
  providers?: ProviderRegistry;
}

export type ExecuteAiTaskResult<TOutput> =
  | {
      ok: true;
      data: TOutput;
      meta: {
        provider: AiProviderId;
        model: string;
        promptVersion: string;
        inputTokens: number;
        outputTokens: number;
        costUsd: number;
        latencyMs: number;
      };
    }
  | {
      ok: false;
      httpStatus: number;
      code:
        | 'blocked_config'
        | 'user_daily_quota_exceeded'
        | 'system_daily_cap_exceeded'
        | 'quota_verification_error'
        | 'validation_failed'
        | 'provider_error';
      userMessage: string;
    };

function stripCodeFences(raw: string): string {
  return raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
}

/**
 * Lớp trung gian duy nhất gọi AI của toàn hệ thống QuoteWise (Giai đoạn 0.9):
 * - Đổi được nhà cung cấp qua cấu hình môi trường (gemini | openai_compatible)
 * - Mọi prompt bắt buộc có phiên bản (prompt.version)
 * - Không công cụ, không quyền ghi DB cho mô hình AI
 * - Đầu ra bắt buộc khớp JSON Schema và mọi lượt chạy được ghi vào ai_runs kèm chi phí thật
 */
export async function executeStructuredAiTask<TOutput>(
  params: ExecuteAiTaskParams<TOutput>
): Promise<ExecuteAiTaskResult<TOutput>> {
  const env = params.env ?? process.env;
  const fileHash = computeSha256Hex(params.file?.base64 ?? params.userText);

  // 1. Kiểm tra cấu hình môi trường (thiếu bất kỳ số hạn mức / giá / khóa nào -> tắt AI)
  const quotaCfg = loadAiQuotaConfig(env);
  if (!quotaCfg.enabled) {
    await params.supabase.from('ai_runs').insert(
      buildSafeAiRunRecord({
        userId: params.userId,
        taskType: params.prompt.taskType,
        docType: params.prompt.docType,
        promptVersion: params.prompt.version,
        provider: env.AI_PROVIDER?.trim() || 'unconfigured',
        model: env.AI_MODEL?.trim() || 'unconfigured',
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
        fileHash,
        validationResult: { valid: false, error_codes: [quotaCfg.reasonCode] },
        status: 'blocked_config',
        errorCode: quotaCfg.reasonCode,
      })
    );
    return {
      ok: false,
      httpStatus: 503,
      code: 'blocked_config',
      userMessage: quotaCfg.userMessage,
    };
  }

  // 2. Kiểm tra hạn mức ngày của tài khoản và trần chi phí ngày toàn hệ thống
  const quotaCheck = await checkAiQuotaBeforeCall(
    params.supabase,
    params.userId,
    quotaCfg
  );
  if (!quotaCheck.allowed) {
    const code =
      quotaCheck.reasonCode === 'ok' ? 'quota_verification_error' : quotaCheck.reasonCode;
    await params.supabase.from('ai_runs').insert(
      buildSafeAiRunRecord({
        userId: params.userId,
        taskType: params.prompt.taskType,
        docType: params.prompt.docType,
        promptVersion: params.prompt.version,
        provider: quotaCfg.provider,
        model: quotaCfg.model,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
        fileHash,
        validationResult: { valid: false, error_codes: [code] },
        status: 'blocked_quota',
        errorCode: code,
      })
    );
    return {
      ok: false,
      httpStatus: code === 'quota_verification_error' ? 503 : 429,
      code,
      userMessage:
        quotaCheck.userMessage ??
        'Đã hết hạn mức AI. Bạn vẫn có thể nhập thủ công ở biểu mẫu bên phải.',
    };
  }

  const registry = { ...DEFAULT_PROVIDERS, ...params.providers };
  const providerClient = registry[quotaCfg.provider];
  if (!providerClient) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'blocked_config',
      userMessage: 'Nhà cung cấp AI được chọn chưa sẵn sàng. Bạn hãy nhập thủ công ở biểu mẫu bên phải.',
    };
  }

  const startedAt = Date.now();
  let providerRes;

  try {
    providerRes = await providerClient.generateStructuredJson({
      apiKey: quotaCfg.apiKey,
      baseUrl: quotaCfg.baseUrl,
      model: quotaCfg.model,
      systemInstruction: params.prompt.systemInstruction,
      userText: params.userText,
      file: params.file,
      responseSchema: params.prompt.responseSchema,
    });
  } catch {
    const latencyMs = Date.now() - startedAt;
    console.error('[ai-gateway] Provider call failed:', quotaCfg.provider);
    await params.supabase.from('ai_runs').insert(
      buildSafeAiRunRecord({
        userId: params.userId,
        taskType: params.prompt.taskType,
        docType: params.prompt.docType,
        promptVersion: params.prompt.version,
        provider: quotaCfg.provider,
        model: quotaCfg.model,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs,
        fileHash,
        validationResult: { valid: false, error_codes: ['provider_error'] },
        status: 'failed',
        errorCode: 'provider_error',
      })
    );
    return {
      ok: false,
      httpStatus: 503,
      code: 'provider_error',
      userMessage:
        'AI đang gặp lỗi kết nối hoặc quá tải. Dữ liệu bạn dán vẫn được giữ nguyên — hãy nhập thủ công bên phải hoặc thử lại (lượt lỗi không trừ hạn mức).',
    };
  }

  const latencyMs = Date.now() - startedAt;
  const costUsd = calculateTokenCostUsd(
    providerRes.inputTokens,
    providerRes.outputTokens,
    quotaCfg.pricing
  );

  // 3. Phân tích JSON và kiểm định nghiêm ngặt theo schema
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFences(providerRes.rawJsonText));
  } catch {
    await params.supabase.from('ai_runs').insert(
      buildSafeAiRunRecord({
        userId: params.userId,
        taskType: params.prompt.taskType,
        docType: params.prompt.docType,
        promptVersion: params.prompt.version,
        provider: quotaCfg.provider,
        model: providerRes.model,
        inputTokens: providerRes.inputTokens,
        outputTokens: providerRes.outputTokens,
        costUsd,
        latencyMs,
        fileHash,
        validationResult: { valid: false, error_codes: ['invalid_json_syntax'] },
        status: 'validation_failed',
        errorCode: 'invalid_json_syntax',
      })
    );
    return {
      ok: false,
      httpStatus: 502,
      code: 'validation_failed',
      userMessage:
        'Phản hồi từ AI không đúng định dạng dữ liệu chuẩn. Hãy nhập thủ công ở biểu mẫu bên phải (lượt lỗi không trừ hạn mức).',
    };
  }

  const schemaCheck = validateJsonAgainstSchema(parsed, params.prompt.responseSchema);
  if (!schemaCheck.valid) {
    await params.supabase.from('ai_runs').insert(
      buildSafeAiRunRecord({
        userId: params.userId,
        taskType: params.prompt.taskType,
        docType: params.prompt.docType,
        promptVersion: params.prompt.version,
        provider: quotaCfg.provider,
        model: providerRes.model,
        inputTokens: providerRes.inputTokens,
        outputTokens: providerRes.outputTokens,
        costUsd,
        latencyMs,
        fileHash,
        validationResult: { valid: false, error_codes: schemaCheck.errorCodes },
        status: 'validation_failed',
        errorCode: 'schema_mismatch',
      })
    );
    return {
      ok: false,
      httpStatus: 502,
      code: 'validation_failed',
      userMessage:
        'Kết quả AI không vượt qua bước kiểm tra cấu trúc an toàn. Hãy nhập thủ công ở biểu mẫu bên phải (lượt lỗi không trừ hạn mức).',
    };
  }

  await params.supabase.from('ai_runs').insert(
    buildSafeAiRunRecord({
      userId: params.userId,
      taskType: params.prompt.taskType,
      docType: params.prompt.docType,
      promptVersion: params.prompt.version,
      provider: quotaCfg.provider,
      model: providerRes.model,
      inputTokens: providerRes.inputTokens,
      outputTokens: providerRes.outputTokens,
      costUsd,
      latencyMs,
      fileHash,
      validationResult: { valid: true, error_codes: [], warning_codes: [] },
      status: 'succeeded',
    })
  );
  recordInMemoryAiSuccess(params.userId, costUsd);

  return {
    ok: true,
    data: parsed as TOutput,
    meta: {
      provider: quotaCfg.provider,
      model: providerRes.model,
      promptVersion: params.prompt.version,
      inputTokens: providerRes.inputTokens,
      outputTokens: providerRes.outputTokens,
      costUsd,
      latencyMs,
    },
  };
}
