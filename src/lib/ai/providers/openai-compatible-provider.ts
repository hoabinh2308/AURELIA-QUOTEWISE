import { toStandardJsonSchema } from '@/lib/ai/schema';
import type { AiProviderClient, AiProviderInput, AiProviderOutput } from '@/lib/ai/providers/types';

export const openAiCompatibleProvider: AiProviderClient = {
  providerId: 'openai_compatible',

  async generateStructuredJson(input: AiProviderInput): Promise<AiProviderOutput> {
    const endpointBase = (input.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    const url = `${endpointBase}/chat/completions`;

    const userContent: Array<Record<string, unknown>> = [];
    if (input.userText.trim()) {
      userContent.push({
        type: 'text',
        text: `Dữ liệu đầu vào:\n${input.userText}`,
      });
    }
    if (input.file) {
      userContent.push({
        type: 'image_url',
        image_url: {
          url: `data:${input.file.mimeType};base64,${input.file.base64}`,
        },
      });
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${input.apiKey}`,
      },
      body: JSON.stringify({
        model: input.model,
        temperature: 0,
        messages: [
          { role: 'system', content: input.systemInstruction },
          { role: 'user', content: userContent },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'quotewise_structured_output',
            strict: true,
            schema: toStandardJsonSchema(input.responseSchema),
          },
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`AI provider HTTP ${response.status}`);
    }

    const json = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const rawJsonText = json.choices?.[0]?.message?.content ?? '';
    return {
      rawJsonText,
      model: json.model || input.model,
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
    };
  },
};
