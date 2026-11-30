import { toGeminiResponseSchema } from '@/lib/ai/schema';
import type { AiProviderClient, AiProviderInput, AiProviderOutput } from '@/lib/ai/providers/types';

export const geminiProvider: AiProviderClient = {
  providerId: 'gemini',

  async generateStructuredJson(input: AiProviderInput): Promise<AiProviderOutput> {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(input.apiKey);
    const model = genAI.getGenerativeModel({
      model: input.model,
      systemInstruction: input.systemInstruction,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: toGeminiResponseSchema(input.responseSchema) as never,
        temperature: 0,
      },
    });

    const parts: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
    if (input.userText.trim()) {
      parts.push(`Dữ liệu đầu vào:\n${input.userText}`);
    }
    if (input.file) {
      parts.push({
        inlineData: {
          data: input.file.base64,
          mimeType: input.file.mimeType,
        },
      });
    }

    const result = await model.generateContent(parts);
    const usage = result.response.usageMetadata;

    return {
      rawJsonText: result.response.text(),
      model: input.model,
      inputTokens: usage?.promptTokenCount ?? 0,
      outputTokens: usage?.candidatesTokenCount ?? 0,
    };
  },
};
