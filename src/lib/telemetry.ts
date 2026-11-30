import crypto from 'node:crypto';
import type { AiRunStatus } from '@/types/database';
import {
  recordAnonymousUsageEvent,
  sanitizeUsageMetadata,
  type UsageInsertClient,
} from '@/lib/usage-tracker';

export { recordAnonymousUsageEvent, sanitizeUsageMetadata, type UsageInsertClient };

export interface TokenPricingUsd {
  inputPer1MUsd: number;
  outputPer1MUsd: number;
}

export function computeSha256Hex(input: string | Uint8Array): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function calculateTokenCostUsd(
  inputTokens: number,
  outputTokens: number,
  pricing: TokenPricingUsd
): number {
  const cleanIn = Number.isFinite(inputTokens) ? Math.max(0, Math.floor(inputTokens)) : 0;
  const cleanOut = Number.isFinite(outputTokens) ? Math.max(0, Math.floor(outputTokens)) : 0;
  const inRate = Number.isFinite(pricing.inputPer1MUsd) ? Math.max(0, pricing.inputPer1MUsd) : 0;
  const outRate = Number.isFinite(pricing.outputPer1MUsd) ? Math.max(0, pricing.outputPer1MUsd) : 0;

  const rawCost = (cleanIn * inRate + cleanOut * outRate) / 1_000_000;
  return Number(rawCost.toFixed(8));
}

export interface BuildAiRunInput {
  userId: string;
  taskType: string;
  docType: string | null;
  promptVersion: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  fileHash: string | null;
  validationResult?: {
    valid?: boolean;
    error_codes?: string[];
    warning_codes?: string[];
  };
  status: AiRunStatus;
  errorCode?: string | null;
}

export function buildSafeAiRunRecord(input: BuildAiRunInput) {
  const inputTokens = Number.isFinite(input.inputTokens) ? Math.max(0, Math.floor(input.inputTokens)) : 0;
  const outputTokens = Number.isFinite(input.outputTokens) ? Math.max(0, Math.floor(input.outputTokens)) : 0;
  const totalTokens = inputTokens + outputTokens;
  const costUsd = Number.isFinite(input.costUsd) ? Math.max(0, Number(input.costUsd.toFixed(8))) : 0;
  const latencyMs = Number.isFinite(input.latencyMs) ? Math.max(0, Math.round(input.latencyMs)) : 0;

  // Chỉ giữ các trường cờ kiểm định, tuyệt đối loại bỏ mọi trường có nguy cơ chứa nội dung chứng từ
  const safeValidation: {
    valid?: boolean;
    error_codes?: string[];
    warning_codes?: string[];
  } = {};

  if (input.validationResult) {
    if (typeof input.validationResult.valid === 'boolean') {
      safeValidation.valid = input.validationResult.valid;
    }
    if (Array.isArray(input.validationResult.error_codes)) {
      safeValidation.error_codes = input.validationResult.error_codes
        .filter((c): c is string => typeof c === 'string')
        .map((c) => c.slice(0, 64));
    }
    if (Array.isArray(input.validationResult.warning_codes)) {
      safeValidation.warning_codes = input.validationResult.warning_codes
        .filter((c): c is string => typeof c === 'string')
        .map((c) => c.slice(0, 64));
    }
  }

  return {
    user_id: input.userId,
    task_type: input.taskType,
    doc_type: input.docType,
    prompt_version: input.promptVersion,
    provider: input.provider,
    model: input.model,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: totalTokens,
    cost_usd: costUsd,
    latency_ms: latencyMs,
    file_hash: input.fileHash,
    validation_result: safeValidation,
    status: input.status,
    error_code: input.errorCode ? String(input.errorCode).slice(0, 80) : null,
  };
}
