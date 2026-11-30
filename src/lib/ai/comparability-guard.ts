import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';
import type {
  ComparabilityDimension,
  ComparabilityWarningOutputItem,
} from './prompts';

export interface QuoteComparabilityInput {
  id: string;
  supplier_name: string;
  quoted_item_name?: string | null;
  quoted_unit?: string | null;
  conversion_factor?: number | null;
  price_basis?: 'ex_factory' | 'foreign_warehouse' | 'delivered_shop' | 'unknown' | null;
  raw_source_text?: string | null;
  translated_text?: string | null;
  user_notes?: string | null;
}

export interface DeterministicComparabilityWarning {
  dimension: ComparabilityDimension | 'unit_conversion';
  severity: 'medium' | 'high';
  message: string;
  source_quote: string;
  affectedSuppliers: string[];
  suggestedQuestion: string;
}

const VALID_DIMENSIONS = new Set<ComparabilityDimension>([
  'spec',
  'quality',
  'defect_handling',
  'service_scope',
  'price_basis',
]);

const PRICE_BASIS_LABELS: Record<string, string> = {
  ex_factory: 'Tại xưởng',
  foreign_warehouse: 'Tại kho nước ngoài',
  delivered_shop: 'Về tận kho shop',
  unknown: 'Chưa rõ điểm nhận giá',
};

/**
 * Kiểm tra cấu trúc "so sánh được không" trước khi xếp hạng:
 * - Phát hiện lệch điểm nhận giá (tại xưởng vs kho ngoại vs tận kho shop)
 * - Phát hiện lệch đơn vị báo giá hoặc chưa có hệ số quy đổi
 * - Không bao giờ tự loại bất kỳ báo giá nào khỏi bảng.
 */
export function checkBatchQuotesComparability(
  quotes: ReadonlyArray<QuoteComparabilityInput>
): {
  comparable: boolean;
  warnings: DeterministicComparabilityWarning[];
  retainedQuoteIds: string[];
} {
  const retainedQuoteIds = (quotes ?? []).map((q) => q.id);
  if (!quotes || quotes.length < 2) {
    return { comparable: true, warnings: [], retainedQuoteIds };
  }

  const warnings: DeterministicComparabilityWarning[] = [];

  const basisMap = new Map<string, string[]>();
  for (const q of quotes) {
    const basis = q.price_basis ?? 'unknown';
    const list = basisMap.get(basis) ?? [];
    list.push(q.supplier_name);
    basisMap.set(basis, list);
  }

  const knownBases = [...basisMap.keys()].filter((b) => b !== 'unknown');
  if (knownBases.length >= 2 || (knownBases.length >= 1 && basisMap.has('unknown'))) {
    const summaryParts = [...basisMap.entries()].map(
      ([basis, names]) => `${PRICE_BASIS_LABELS[basis] ?? basis}: ${names.join(', ')}`
    );
    warnings.push({
      dimension: 'price_basis',
      severity: 'high',
      message: `Các báo giá đang ở điểm nhận giá khác nhau (${summaryParts.join(' | ')}). Cần cộng đủ chi phí chặng còn thiếu trước khi so ngang đơn giá.`,
      source_quote: summaryParts.join(' ; '),
      affectedSuppliers: quotes.map((q) => q.supplier_name),
      suggestedQuestion:
        'Hỏi lại từng bên xem giá đã bao gồm chặng vận chuyển về tới kho gom hoặc kho shop chưa.',
    });
  }

  const unitGroups = new Map<string, string[]>();
  for (const q of quotes) {
    const u = (q.quoted_unit ?? '').trim().toLowerCase();
    if (!u) continue;
    const list = unitGroups.get(u) ?? [];
    list.push(q.supplier_name);
    unitGroups.set(u, list);
  }
  const missingConv = quotes.filter(
    (q) =>
      q.quoted_unit &&
      q.quoted_unit.trim() !== '' &&
      (q.conversion_factor === null || q.conversion_factor === undefined || q.conversion_factor <= 0)
  );
  if (unitGroups.size >= 2 && missingConv.length > 0) {
    warnings.push({
      dimension: 'unit_conversion',
      severity: 'medium',
      message: `Các xưởng báo theo đơn vị khác nhau (${[...unitGroups.keys()].join(', ')}) và còn xưởng chưa chốt hệ số quy đổi.`,
      source_quote: missingConv.map((q) => `${q.supplier_name}: ${q.quoted_unit}`).join('; '),
      affectedSuppliers: missingConv.map((q) => q.supplier_name),
      suggestedQuestion: 'Xác nhận mỗi kiện/thùng/lô quy đổi ra bao nhiêu đơn vị lẻ.',
    });
  }

  return {
    comparable: warnings.length === 0,
    warnings,
    retainedQuoteIds,
  };
}

/**
 * Xác thực đầu ra [AI 9]: chỉ giữ cảnh báo có trích nguyên văn source_quote hợp lệ
 * và không tự loại bất kỳ báo giá nào khỏi batch.
 */
export function verifyAiComparabilityWarnings(params: {
  aiWarnings: ReadonlyArray<ComparabilityWarningOutputItem>;
  quotes: ReadonlyArray<QuoteComparabilityInput>;
}): {
  warnings: ComparabilityWarningOutputItem[];
  retainedQuoteIds: string[];
} {
  const retainedQuoteIds = (params.quotes ?? []).map((q) => q.id);
  const warnings: ComparabilityWarningOutputItem[] = [];

  for (const item of params.aiWarnings ?? []) {
    if (!VALID_DIMENSIONS.has(item.dimension)) continue;
    const cleanSource = sanitizePIIBeforeAI(item.source_quote ?? '').sanitizedText.trim();
    const cleanWarning = sanitizePIIBeforeAI(item.warning ?? '').sanitizedText.trim();
    const cleanQuestion = sanitizePIIBeforeAI(item.suggested_question ?? '').sanitizedText.trim();
    if (!cleanSource || !cleanWarning) continue;

    warnings.push({
      dimension: item.dimension,
      severity:
        item.severity === 'low' || item.severity === 'medium' || item.severity === 'high'
          ? item.severity
          : 'medium',
      supplier_name: sanitizePIIBeforeAI(item.supplier_name ?? '').sanitizedText.trim() || 'Chung',
      source_quote: cleanSource,
      warning: cleanWarning,
      suggested_question: cleanQuestion || 'Hỏi xác nhận lại tiêu chuẩn đồng nhất giữa các xưởng.',
    });
  }

  return {
    warnings,
    retainedQuoteIds,
  };
}
