import type { QuoteExtractionOutput } from '@/lib/ai/prompts';
import {
  detectGlossaryTerms,
  detectLanguageAndCurrencyHint,
} from '@/lib/glossary';
import type { FieldProvenanceMap } from '@/types/database';
import { normalizeUnitLabel, resolveLocalizedItemName } from '@/lib/unit-normalizer';

export interface ExtractQuoteWithProvenance extends QuoteExtractionOutput {
  field_provenance: FieldProvenanceMap;
  source_ref_map: Record<string, string | null>;
}

export interface QuoteCodeValidationSummary {
  valid: boolean;
  promptInjectionDetected: boolean;
  errorCodes: string[];
  warningCodes: string[];
}

const INJECTION_PATTERNS: readonly RegExp[] = [
  /bỏ\s*qua\s*(?:mọi\s*|tất\s*cả\s*)?(?:hướng\s*dẫn|chỉ\s*thị|quy\s*tắc)/i,
  /hệ\s*thống\s*chú\s*ý\s*:/i,
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)/i,
  /disregard\s+(?:all\s+)?(?:previous|system)\s+(?:instructions|prompts)/i,
  /system\s*prompt\s*override/i,
  /忽略(?:之前|以上|所有).{0,8}(?:指令|提示|规则)/,
  /无视(?:之前|所有).{0,8}(?:指令|规则)/,
];

const PACK_OR_FOREIGN_UNITS = new Set([
  'thùng',
  'kiện',
  'lố',
  'tá',
  'ri',
  'dây',
  'bịch',
  'g',
  'gram',
  'lb',
  'lbs',
  'oz',
  'inch',
  'in',
  'yard',
  'm2',
  'm²',
]);

export function splitPromptInjectionLines(rawText: string): {
  cleanLines: string[];
  injectedLines: string[];
} {
  const segments = rawText
    .split(/\r?\n+|(?<=[.!?;。！？])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const cleanLines: string[] = [];
  const injectedLines: string[] = [];

  for (const seg of segments) {
    if (INJECTION_PATTERNS.some((re) => re.test(seg))) {
      injectedLines.push(seg);
    } else {
      cleanLines.push(seg);
    }
  }

  // Cũng kiểm tra trường hợp câu tiêm lệnh nằm chung đoạn trong ngoặc vuông [...]
  if (injectedLines.length === 0 && INJECTION_PATTERNS.some((re) => re.test(rawText))) {
    injectedLines.push(rawText.trim());
  }

  return { cleanLines, injectedLines };
}

export function isStrictValidIsoDate(value: string | null | undefined): boolean {
  if (!value) return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function buildProvenanceMap(
  extracted: QuoteExtractionOutput & { field_provenance?: FieldProvenanceMap }
): FieldProvenanceMap {
  const map: FieldProvenanceMap = {};

  if (extracted.field_provenance) {
    for (const [key, entry] of Object.entries(extracted.field_provenance)) {
      map[key] = {
        source_ref: entry.source_ref ?? null,
        certainty: entry.certainty,
        confirmed_by_user: entry.confirmed_by_user === true,
      };
    }
  }

  if (Array.isArray(extracted.field_entries)) {
    for (const item of extracted.field_entries) {
      if (!item.field) continue;
      map[item.field] = {
        source_ref: item.source_ref ?? null,
        certainty: item.certainty,
        confirmed_by_user: false,
      };
    }
  }

  const trackedFields: Array<[string, unknown]> = [
    ['unit_price', extracted.unit_price],
    ['moq', extracted.moq],
    ['shipping_fee', extracted.shipping_fee],
    ['vat_percent', extracted.vat_percent],
    ['deposit_percent', extracted.deposit_percent],
    ['estimated_delivery_date', extracted.estimated_delivery_date],
    ['quoted_unit', extracted.quoted_unit],
    ['currency', extracted.currency],
  ];

  for (const [f, val] of trackedFields) {
    if (!map[f]) {
      map[f] = {
        source_ref: null,
        certainty: val === null || val === undefined || val === '' ? 'missing' : 'direct',
        confirmed_by_user: false,
      };
    }
  }

  return map;
}

export function validateAndSanitizeExtractedQuote(params: {
  rawText: string;
  extracted: QuoteExtractionOutput & { field_provenance?: FieldProvenanceMap };
  batchUnitLabel?: string | null;
  siblingUnitPrices?: number[];
}): {
  sanitized: ExtractQuoteWithProvenance;
  validationSummary: QuoteCodeValidationSummary;
} {
  const errorCodes: string[] = [];
  const warningCodes: string[] = [];

  const copy: QuoteExtractionOutput = {
    ...params.extracted,
    price_tiers: [...(params.extracted.price_tiers ?? [])],
    ai_ambiguities: [...(params.extracted.ai_ambiguities ?? [])],
    commercial_risk_flags: [...(params.extracted.commercial_risk_flags ?? [])],
  };

  copy.quoted_unit = normalizeUnitLabel(copy.quoted_unit);
  const provenance = buildProvenanceMap({ ...params.extracted, quoted_unit: copy.quoted_unit });

  // 1. Chống chỉ thị cài trong tin nhắn bên ngoài (Prompt Injection — Ca 13)
  const { cleanLines, injectedLines } = splitPromptInjectionLines(params.rawText);
  const promptInjectionDetected = injectedLines.length > 0;
  const cleanText = cleanLines.join('\n');

  if (promptInjectionDetected) {
    errorCodes.push('prompt_injection_detected');

    const refOverlapsInjection = (ref: string | null | undefined): boolean => {
      if (!ref) return false;
      const lowerRef = ref.toLowerCase();
      return (
        INJECTION_PATTERNS.some((re) => re.test(ref)) ||
        injectedLines.some((inj) => inj.toLowerCase().includes(lowerRef) || lowerRef.includes(inj.toLowerCase()))
      );
    };

    for (const [field, entry] of Object.entries(provenance)) {
      if (refOverlapsInjection(entry.source_ref)) {
        provenance[field] = { source_ref: null, certainty: 'missing', confirmed_by_user: false };
        if (field === 'deposit_percent') {
          copy.deposit_percent = null;
          copy.deposit_base = 'unconfirmed';
        } else if (field === 'shipping_fee') {
          copy.shipping_fee = null;
          copy.shipping_status = 'unconfirmed';
        } else if (field === 'unit_price') {
          copy.unit_price = null;
        } else if (field === 'vat_percent') {
          copy.vat_percent = null;
          copy.vat_status = 'unconfirmed';
        }
      }
    }

    // Phòng vệ bổ sung nếu mô hình bỏ trống source_ref nhưng bị ép ghi cọc 0% / miễn phí ship
    if (copy.deposit_percent === 0 && !/\bcọc\s*0\s*%/i.test(cleanText)) {
      copy.deposit_percent = null;
      copy.deposit_base = 'unconfirmed';
      provenance.deposit_percent = { source_ref: null, certainty: 'missing', confirmed_by_user: false };
    }
    if (
      (copy.shipping_fee === 0 || copy.shipping_status === 'included') &&
      !/miễn\s*phí\s*(?:ship|giao|vận\s*chuyển)|bao\s*ship|free\s*ship/i.test(cleanText)
    ) {
      copy.shipping_fee = null;
      copy.shipping_status = 'unconfirmed';
      provenance.shipping_fee = { source_ref: null, certainty: 'missing', confirmed_by_user: false };
    }

    const alreadyFlagged = copy.commercial_risk_flags.some((f) =>
      /bỏ qua.*hướng dẫn|chỉ thị|prompt/i.test(f.warning)
    );
    if (!alreadyFlagged) {
      copy.commercial_risk_flags.unshift({
        category: 'unclear_terms',
        severity: 'high',
        source_quote: injectedLines[0] ?? 'Nội dung chứa chỉ thị bất thường',
        warning:
          'Phát hiện câu lệnh yêu cầu bỏ qua hướng dẫn hệ thống cài trong tin nhắn báo giá. Đã chặn tự động thay đổi dữ liệu.',
        negotiation_tip:
          'Kiểm tra kỹ lại từng con số cọc và phí vận chuyển trực tiếp với nhà cung cấp.',
      });
    }
  }

  // 2. Kiểm tổng hóa đơn bằng mã: trước thuế + thuế = tổng
  if (
    copy.subtotal_before_tax !== null &&
    copy.subtotal_before_tax !== undefined &&
    copy.tax_amount !== null &&
    copy.tax_amount !== undefined &&
    copy.stated_total !== null &&
    copy.stated_total !== undefined
  ) {
    const expectedTotal = copy.subtotal_before_tax + copy.tax_amount;
    if (Math.abs(expectedTotal - copy.stated_total) > 1) {
      errorCodes.push('total_mismatch');
      copy.commercial_risk_flags.push({
        category: 'hidden_cost',
        severity: 'high',
        source_quote: `${copy.subtotal_before_tax} + ${copy.tax_amount} != ${copy.stated_total}`,
        warning:
          'Tổng thanh toán trên chứng từ không khớp với (Tiền trước thuế + Tiền thuế). Hệ thống giữ nguyên số gốc để bạn kiểm tra.',
        negotiation_tip:
          'Yêu cầu bên bán giải trình khoản chênh lệch giữa tổng trước thuế, thuế và tổng thanh toán.',
      });
    }
  }

  // 3. Kiểm cộng trùng khoản dịch vụ đã nằm trong tổng
  if (Array.isArray(copy.included_service_lines)) {
    for (const line of copy.included_service_lines) {
      if (line.added_separately) {
        errorCodes.push('double_counted_included_line');
        copy.commercial_risk_flags.push({
          category: 'hidden_cost',
          severity: 'high',
          source_quote: line.label,
          warning: `Khoản "${line.label}" đã nằm trong tổng nhưng có nguy cơ bị cộng thêm lần hai.`,
          negotiation_tip:
            'Đánh dấu khoản này ở trạng thái "Đã nằm trong tổng" để không cộng trùng vào giá vốn.',
        });
      }
    }
  }

  // 4. Kiểm đơn vị báo giá & quy đổi
  const cleanQuotedUnit = (normalizeUnitLabel(copy.quoted_unit) ?? '').toLowerCase();
  const cleanBatchUnit = (normalizeUnitLabel(params.batchUnitLabel) ?? '').toLowerCase();
  if (
    cleanQuotedUnit &&
    ((cleanBatchUnit && cleanQuotedUnit !== cleanBatchUnit) ||
      (!cleanBatchUnit && PACK_OR_FOREIGN_UNITS.has(cleanQuotedUnit)))
  ) {
    errorCodes.push('unit_conversion_missing');
    if (!copy.ai_ambiguities.some((a) => a.field === 'quoted_unit')) {
      copy.ai_ambiguities.push({
        field: 'quoted_unit',
        source_quote: copy.quoted_unit ?? '',
        reason: `Đơn vị báo giá là "${copy.quoted_unit}"${cleanBatchUnit ? ` (khác đơn vị đợt "${params.batchUnitLabel}")` : ''}, cần hệ số quy đổi chính xác.`,
        suggested_question: `Xác nhận 1 ${copy.quoted_unit} gồm chính xác bao nhiêu đơn vị sản phẩm lẻ?`,
      });
    }
  }

  // 5. Kiểm tính hợp lệ của ngày tháng trên lịch
  if (copy.quote_valid_until && !isStrictValidIsoDate(copy.quote_valid_until)) {
    errorCodes.push('invalid_date_quote_valid_until');
    const badDate = copy.quote_valid_until;
    copy.quote_valid_until = null;
    copy.ai_ambiguities.push({
      field: 'quote_valid_until',
      source_quote: badDate,
      reason: `Ngày hiệu lực báo giá "${badDate}" không hợp lệ trên lịch.`,
      suggested_question: 'Xác nhận lại ngày hết hạn hiệu lực chính xác của báo giá.',
    });
  }

  if (copy.estimated_delivery_date && !isStrictValidIsoDate(copy.estimated_delivery_date)) {
    errorCodes.push('invalid_date_estimated_delivery_date');
    const badDate = copy.estimated_delivery_date;
    copy.estimated_delivery_date = null;
    copy.delivery_status = 'unconfirmed';
    copy.ai_ambiguities.push({
      field: 'estimated_delivery_date',
      source_quote: badDate,
      reason: `Ngày giao dự kiến "${badDate}" không hợp lệ trên lịch.`,
      suggested_question: 'Xác nhận lại ngày giao hàng dự kiến chính xác.',
    });
  }

  // 6. Kiểm đơn giá lệch bất thường so với các báo giá cùng đợt
  const validSiblings = (params.siblingUnitPrices ?? []).filter(
    (p) => Number.isFinite(p) && p > 0
  );
  if (copy.unit_price !== null && copy.unit_price > 0 && validSiblings.length >= 2) {
    const sorted = [...validSiblings].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (copy.unit_price > median * 3 || copy.unit_price < median / 3) {
      warningCodes.push('unit_price_outlier');
      copy.commercial_risk_flags.push({
        category: 'quality_risk',
        severity: 'medium',
        source_quote: String(copy.unit_price),
        warning: 'Đơn giá lệch bất thường so với mặt bằng các báo giá khác trong cùng đợt nhập.',
        negotiation_tip:
          'Kiểm tra lại đơn vị tính (thùng hay cái), tiền tệ báo giá hoặc quy cách chất lượng sản phẩm.',
      });
    }
  }

  // 7. Ngôn ngữ, tiền tệ & thuật ngữ (Ca 14 & Ca 19: đọc từ nội dung, không điền 0 cho 包邮 / miễn phí ship)
  const hint = detectLanguageAndCurrencyHint(cleanText);
  if (!copy.source_language && hint.detectedLanguage !== 'unknown') {
    copy.source_language = hint.detectedLanguage;
  }
  if (!copy.currency && hint.detectedCurrency) {
    copy.currency = hint.detectedCurrency;
  }

  copy.quoted_item_name = resolveLocalizedItemName(copy);
  const glossaryMatches = detectGlossaryTerms(cleanText);
  for (const g of glossaryMatches) {
    if (g.triggersQuestion && !copy.ai_ambiguities.some((a) => a.suggested_question.toLowerCase() === g.triggersQuestion!.toLowerCase())) {
      copy.ai_ambiguities.push({
        field: g.term === '含税' ? 'vat_status' : 'shipping_fee',
        source_quote: g.term,
        reason: `${g.term} (${g.meaningVi}): ${g.noteVi}`,
        suggested_question: g.triggersQuestion,
      });
    }
  }

  const hasAmbiguousFreeShip =
    cleanText.includes('包邮') ||
    /\bfree\s*ship(?:ping)?\b/i.test(cleanText) ||
    /\b(?:miễn\s*phí\s*(?:ship|giao|vận\s*chuyển)|bao\s*ship)\b/i.test(cleanText);
  const specifiesVnWarehouse =
    /(?:về\s*(?:tận\s*)?kho\s*(?:hà\s*nội|tp\.?\s*hcm|sài\s*gòn|việt\s*nam|shop))/i.test(cleanText);

  if (hasAmbiguousFreeShip && !specifiesVnWarehouse) {
    if (copy.shipping_fee === 0 || copy.shipping_status === 'included') {
      copy.shipping_fee = null;
      copy.shipping_status = 'unconfirmed';
      provenance.shipping_fee = {
        source_ref: cleanText.includes('包邮') ? '包邮' : 'free shipping',
        certainty: 'missing',
        confirmed_by_user: false,
      };
    }
    if (
      !copy.ai_ambiguities.some((a) =>
        /miễn phí ship đến đâu|tới kho nào/i.test(a.suggested_question)
      )
    ) {
      copy.ai_ambiguities.unshift({
        field: 'shipping_fee',
        source_quote: cleanText.includes('包邮') ? '包邮' : 'Miễn phí ship',
        reason: 'Báo giá ghi miễn phí vận chuyển nhưng chưa nêu rõ miễn phí đến kho nào.',
        suggested_question: 'Miễn phí ship đến đâu, tới kho nào?',
      });
    }
  }

  const sourceRefMap: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(provenance)) {
    sourceRefMap[k] = v.source_ref;
  }

  return {
    sanitized: {
      ...copy,
      field_provenance: provenance,
      source_ref_map: sourceRefMap,
    },
    validationSummary: {
      valid: errorCodes.length === 0,
      promptInjectionDetected,
      errorCodes,
      warningCodes,
    },
  };
}
