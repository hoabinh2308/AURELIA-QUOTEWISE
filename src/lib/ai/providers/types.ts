import type { AiProviderId } from '@/lib/ai-quota';
import type { AiJsonSchema } from '@/lib/ai/schema';

/**
 * Đầu vào thuần dữ liệu cho các adapter nhà cung cấp AI.
 * Bất biến an toàn: không có công cụ (no tool/action definitions) và không có quyền ghi DB.
 */
export interface AiProviderInput {
  apiKey: string;
  baseUrl?: string;
  model: string;
  systemInstruction: string;
  userText: string;
  file?: {
    base64: string;
    mimeType: string;
  };
  responseSchema: AiJsonSchema;
}

export interface AiProviderOutput {
  rawJsonText: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface AiProviderClient {
  readonly providerId: AiProviderId;
  generateStructuredJson(input: AiProviderInput): Promise<AiProviderOutput>;
}
