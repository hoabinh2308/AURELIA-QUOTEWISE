import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';

const FORBIDDEN_USAGE_KEYS = new Set([
  'email',
  'phone',
  'shop_phone',
  'shop_name',
  'display_name',
  'supplier_name',
  'supplier_contact',
  'raw_text',
  'rawtext',
  'raw_source_text',
  'source_quote',
  'file',
  'filebase64',
  'user_notes',
  'selection_note',
  'user_id',
]);

export function sanitizeUsageMetadata(
  meta: Record<string, unknown> | null | undefined
): Record<string, string | number | boolean | null> {
  if (!meta) return {};
  const clean: Record<string, string | number | boolean | null> = {};

  for (const [key, val] of Object.entries(meta)) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_USAGE_KEYS.has(lower)) continue;

    if (typeof val === 'boolean' || val === null) {
      clean[key] = val;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      clean[key] = val;
    } else if (typeof val === 'string') {
      const sanitized = sanitizePIIBeforeAI(val.slice(0, 80)).sanitizedText;
      clean[key] = sanitized;
    }
  }

  return clean;
}

export interface UsageInsertClient {
  from(table: string): {
    insert(payload: Record<string, unknown>): PromiseLike<{ error: unknown }>;
  };
}

export async function recordAnonymousUsageEvent(
  supabase: UsageInsertClient,
  event: {
    eventName: string;
    durationMs?: number | null;
    metadata?: Record<string, unknown>;
  },
  userMetadata?: Record<string, unknown> | null
): Promise<void> {
  if (userMetadata?.telemetry_opt_out === true) {
    return;
  }

  const eventName = event.eventName.trim();
  if (!eventName) return;

  const durationMs =
    typeof event.durationMs === 'number' && Number.isFinite(event.durationMs) && event.durationMs >= 0
      ? Math.round(event.durationMs)
      : null;

  try {
    await supabase.from('usage_events').insert({
      event_name: eventName,
      duration_ms: durationMs,
      metadata: sanitizeUsageMetadata(event.metadata),
    });
  } catch {
    // Không làm gián đoạn thao tác chính của người dùng khi ghi thống kê ẩn danh lỗi
  }
}

export interface FieldCorrectionDraft {
  docType: string;
  promptVersion: string | null;
  fieldName: string;
  aiValue: string | null;
  aiCertainty: 'direct' | 'inferred' | 'missing';
  userValue: string | null;
}

/**
 * Ghi nhận ẩn danh các trường người dùng sửa lại sau khi AI trích (Mục 6.6 & 8.2):
 * Che PII hoàn toàn và tôn trọng telemetry_opt_out của người dùng.
 */
export async function recordAnonymousFieldCorrections(
  supabase: {
    from(table: string): {
      insert(payload: Record<string, unknown> | Record<string, unknown>[]): PromiseLike<{ error: unknown }>;
    };
  },
  corrections: FieldCorrectionDraft[],
  userMetadata?: Record<string, unknown> | null
): Promise<void> {
  if (userMetadata?.telemetry_opt_out === true || corrections.length === 0) {
    return;
  }

  const rows = corrections
    .filter((c) => c.fieldName.trim() !== '' && (c.aiValue ?? '') !== (c.userValue ?? ''))
    .map((c) => ({
      doc_type: c.docType || 'supplier_quote',
      prompt_version: c.promptVersion ?? null,
      field_name: c.fieldName.trim(),
      ai_value: c.aiValue ? sanitizePIIBeforeAI(c.aiValue.slice(0, 120)).sanitizedText : null,
      ai_certainty: c.aiCertainty,
      user_value: c.userValue ? sanitizePIIBeforeAI(c.userValue.slice(0, 120)).sanitizedText : null,
    }));

  if (rows.length === 0) return;

  try {
    await supabase.from('field_corrections').insert(rows);
  } catch {
    // Không chặn luồng lưu báo giá khi ghi nhận field_corrections lỗi
  }
}
