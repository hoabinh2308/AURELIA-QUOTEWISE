import type {
  ExtractedDocumentCostLine,
  InvoiceExtractionOutput,
  OrderScreenshotExtractionOutput,
} from './prompts';
import type {
  CommercialRiskFlag,
  CostLineStatus,
  CostLineType,
} from '@/lib/economics-engine';
import type { AiAmbiguity } from '@/types/database';

export interface ParsedPageIndicator {
  currentPage: number;
  totalPages: number;
  isIncompleteMultiPage: boolean;
}

const REDACTED_MARKER_RE =
  /^\s*(?:\[?(?:REDACTED|MASKED|HIDDEN|SĐT ĐÃ CHE|EMAIL ĐÃ CHE|STK ĐÃ CHE|ĐÃ CHE)\]?|\*{3,}|█+|x{4,})\s*$/i;

export function scrubRedactedValue(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (REDACTED_MARKER_RE.test(trimmed)) return null;
  return trimmed;
}

/**
 * Phát hiện ký hiệu phân trang như "01/03", "Trang 1/3", "Page 1 of 3".
 */
export function parsePageIndicator(
  indicator: string | null | undefined
): ParsedPageIndicator | null {
  if (!indicator) return null;
  const text = indicator.trim();
  if (!text) return null;

  const patterns: RegExp[] = [
    /(?:trang|page|pg\.?)?\s*0*(\d{1,2})\s*\/\s*0*(\d{1,2})(?!\d)/i,
    /(?:trang|page)\s*0*(\d{1,2})\s*(?:of|trên)\s*0*(\d{1,2})/i,
    /第\s*0*(\d{1,2})\s*页\s*\/\s*共?\s*0*(\d{1,2})\s*页/,
  ];

  for (const re of patterns) {
    const match = re.exec(text);
    if (!match) continue;
    const currentPage = Number(match[1]);
    const totalPages = Number(match[2]);
    if (
      Number.isInteger(currentPage) &&
      Number.isInteger(totalPages) &&
      currentPage >= 1 &&
      totalPages >= currentPage &&
      totalPages <= 99
    ) {
      return {
        currentPage,
        totalPages,
        isIncompleteMultiPage: totalPages > 1,
      };
    }
  }

  return null;
}

export interface NormalizedExtractedCostLine {
  cost_type: CostLineType;
  label: string;
  amount: number | null;
  status: CostLineStatus;
  included_in_total: boolean;
  source_ref: string;
  certainty: 'direct' | 'inferred' | 'missing';
}

function normalizeCostLines(
  lines: ExtractedDocumentCostLine[],
  subtotalBeforeTax: number | null,
  statedTotal: number | null
): {
  normalizedCostLines: NormalizedExtractedCostLine[];
  warningCodes: string[];
} {
  const warningCodes: string[] = [];
  const normalizedCostLines: NormalizedExtractedCostLine[] = (lines ?? []).map((line) => {
    const isIncluded =
      line.included_in_total === true ||
      (line.amount !== null &&
        subtotalBeforeTax !== null &&
        statedTotal !== null &&
        line.amount <= subtotalBeforeTax &&
        line.label.toLowerCase().includes('đã gồm'));

    if (isIncluded && line.included_in_total !== true) {
      warningCodes.push('possible_double_counted_service_line');
    }

    return {
      cost_type: line.cost_type,
      label: line.label,
      amount: line.amount,
      status: isIncluded ? 'included_in_total' : line.certainty === 'direct' ? 'confirmed' : 'unconfirmed',
      included_in_total: isIncluded,
      source_ref: line.source_ref,
      certainty: line.certainty,
    };
  });

  return { normalizedCostLines, warningCodes };
}

function appendMissingAppendixSignals(params: {
  pageIndicator: string | null;
  uploadedPageCount: number;
  rawText?: string;
  ambiguities: AiAmbiguity[];
  flags: CommercialRiskFlag[];
}): {
  pageInfo: ParsedPageIndicator | null;
  missingAppendix: boolean;
  ambiguities: AiAmbiguity[];
  flags: CommercialRiskFlag[];
} {
  const pageInfo =
    parsePageIndicator(params.pageIndicator) ?? parsePageIndicator(params.rawText ?? null);
  const missingAppendix = Boolean(
    pageInfo && pageInfo.totalPages > Math.max(1, params.uploadedPageCount)
  );

  const ambiguities = [...(params.ambiguities ?? [])];
  const flags = [...(params.flags ?? [])];

  if (missingAppendix && pageInfo) {
    const indicatorLabel = `${String(pageInfo.currentPage).padStart(2, '0')}/${String(
      pageInfo.totalPages
    ).padStart(2, '0')}`;
    if (!flags.some((f) => f.warning.toLowerCase().includes('thiếu phụ lục'))) {
      flags.push({
        category: 'document_gap',
        severity: 'high',
        source_quote: params.pageIndicator ?? indicatorLabel,
        warning: `Chứng từ ghi trang ${indicatorLabel} nhưng mới nhận ${params.uploadedPageCount}/${pageInfo.totalPages} trang — thiếu phụ lục / trang tiếp theo.`,
        negotiation_tip:
          'Yêu cầu bên bán hoặc vận chuyển gửi nốt các trang còn lại trước khi đối chiếu và đặt cọc.',
      });
    }
    if (!ambiguities.some((a) => a.reason.toLowerCase().includes('thiếu phụ lục'))) {
      ambiguities.push({
        field: 'page_indicator',
        source_quote: params.pageIndicator ?? indicatorLabel,
        reason: `Phát hiện chứng từ phân trang ${indicatorLabel} — thiếu phụ lục các trang còn lại.`,
        suggested_question: `Vui lòng cung cấp đủ toàn bộ ${pageInfo.totalPages} trang (${indicatorLabel} trở đi) để kiểm tra bảng kê và điều khoản đầy đủ.`,
      });
    }
  }

  return { pageInfo, missingAppendix, ambiguities, flags };
}

export interface InvoiceValidationResult {
  valid: boolean;
  arithmeticMatched: boolean | null;
  invoiceStatusLabel: string | null;
  pageInfo: ParsedPageIndicator | null;
  missingAppendix: boolean;
  errorCodes: string[];
  warningCodes: string[];
  normalizedCostLines: NormalizedExtractedCostLine[];
  sanitized: InvoiceExtractionOutput;
}

/**
 * Kiểm chứng toán học hóa đơn GTGT: tiền hàng + thuế = tổng, chống cộng đúp phí dịch vụ
 * đã nằm trong tổng, giữ nguyên nhãn "Chưa cấp số" và kiểm tra thiếu phụ lục (Ca 5).
 */
export function validateInvoiceExtraction(params: {
  extracted: InvoiceExtractionOutput;
  uploadedPageCount?: number;
  rawText?: string;
}): InvoiceValidationResult {
  const { extracted, uploadedPageCount = 1, rawText = '' } = params;
  const errorCodes: string[] = [];
  const warningCodes: string[] = [];

  const cleanSupplier = scrubRedactedValue(extracted.supplier_name);
  const cleanNumber = scrubRedactedValue(extracted.invoice_number);
  let statusLabel = scrubRedactedValue(extracted.invoice_status_label);

  if (
    !statusLabel &&
    (/chưa\s*cấp\s*số/i.test(rawText) ||
      /chưa\s*cấp\s*số/i.test(extracted.invoice_number ?? ''))
  ) {
    statusLabel = 'Chưa cấp số';
  }
  const finalInvoiceNumber =
    cleanNumber && /chưa\s*cấp\s*số/i.test(cleanNumber) ? null : cleanNumber;
  if (cleanNumber && /chưa\s*cấp\s*số/i.test(cleanNumber) && !statusLabel) {
    statusLabel = 'Chưa cấp số';
  }

  let arithmeticMatched: boolean | null = null;
  const sub = extracted.subtotal_before_tax;
  const tax = extracted.tax_amount;
  const stated = extracted.stated_total;

  if (sub !== null && tax !== null && stated !== null) {
    const sum = sub + tax;
    arithmeticMatched = Math.abs(sum - stated) <= 1;
    if (!arithmeticMatched) {
      errorCodes.push('invoice_total_mismatch');
    }
  }

  const { normalizedCostLines, warningCodes: lineWarnings } = normalizeCostLines(
    extracted.cost_lines ?? [],
    sub,
    stated
  );
  warningCodes.push(...lineWarnings);

  const appendix = appendMissingAppendixSignals({
    pageIndicator: extracted.page_indicator,
    uploadedPageCount,
    rawText,
    ambiguities: extracted.ai_ambiguities ?? [],
    flags: extracted.commercial_risk_flags ?? [],
  });

  if (appendix.missingAppendix) {
    warningCodes.push('missing_appendix');
  }

  if (statusLabel === 'Chưa cấp số') {
    warningCodes.push('unissued_invoice_number');
  }

  const flags = [...appendix.flags];
  if (arithmeticMatched === false && sub !== null && tax !== null && stated !== null) {
    flags.push({
      category: 'unclear_terms',
      severity: 'high',
      source_quote: `${sub} + ${tax} != ${stated}`,
      warning: `Tổng tiền hóa đơn không khớp: tiền hàng (${sub}) + thuế (${tax}) = ${
        sub + tax
      }, khác với tổng ghi nhận (${stated}).`,
      negotiation_tip: 'Kiểm tra lại ảnh hóa đơn gốc hoặc yêu cầu bên bán xuất bản rõ nét hơn.',
    });
  }

  return {
    valid: errorCodes.length === 0,
    arithmeticMatched,
    invoiceStatusLabel: statusLabel,
    pageInfo: appendix.pageInfo,
    missingAppendix: appendix.missingAppendix,
    errorCodes,
    warningCodes,
    normalizedCostLines,
    sanitized: {
      ...extracted,
      supplier_name: cleanSupplier,
      invoice_number: finalInvoiceNumber,
      invoice_status_label: statusLabel,
      ai_ambiguities: appendix.ambiguities,
      commercial_risk_flags: flags,
    },
  };
}

export interface OrderScreenshotValidationResult {
  pageInfo: ParsedPageIndicator | null;
  missingAppendix: boolean;
  warningCodes: string[];
  normalizedCostLines: NormalizedExtractedCostLine[];
  sanitized: OrderScreenshotExtractionOutput;
}

/**
 * Kiểm chứng ảnh chụp đơn hàng sau che PII: giữ null tại vùng đã che,
 * phát hiện phân trang 01/03 và gắn cờ "thiếu phụ lục" (Ca 6).
 */
export function validateOrderScreenshotExtraction(params: {
  extracted: OrderScreenshotExtractionOutput;
  uploadedPageCount?: number;
  rawText?: string;
}): OrderScreenshotValidationResult {
  const { extracted, uploadedPageCount = 1, rawText = '' } = params;
  const warningCodes: string[] = [];

  const cleanPlatform = scrubRedactedValue(extracted.platform_or_supplier);
  const cleanOrderStatus = scrubRedactedValue(extracted.order_status);
  const cleanSummary = scrubRedactedValue(extracted.item_summary);

  const { normalizedCostLines, warningCodes: lineWarnings } = normalizeCostLines(
    extracted.cost_lines ?? [],
    extracted.subtotal_before_tax,
    extracted.stated_total
  );
  warningCodes.push(...lineWarnings);

  const appendix = appendMissingAppendixSignals({
    pageIndicator: extracted.page_indicator,
    uploadedPageCount,
    rawText,
    ambiguities: extracted.ai_ambiguities ?? [],
    flags: extracted.commercial_risk_flags ?? [],
  });

  if (appendix.missingAppendix) {
    warningCodes.push('missing_appendix');
  }

  return {
    pageInfo: appendix.pageInfo,
    missingAppendix: appendix.missingAppendix,
    warningCodes,
    normalizedCostLines,
    sanitized: {
      ...extracted,
      platform_or_supplier: cleanPlatform,
      order_status: cleanOrderStatus,
      item_summary: cleanSummary,
      ai_ambiguities: appendix.ambiguities,
      commercial_risk_flags: appendix.flags,
    },
  };
}

export interface DocumentPassDiff {
  field: string;
  pass1Value: unknown;
  pass2Value: unknown;
}

export function compareInvoiceOrOrderPasses(
  pass1: Record<string, unknown>,
  pass2: Record<string, unknown>,
  fields: ReadonlyArray<string>
): { hasDifferences: boolean; diffs: DocumentPassDiff[] } {
  const diffs: DocumentPassDiff[] = [];
  for (const field of fields) {
    const v1 = pass1[field] ?? null;
    const v2 = pass2[field] ?? null;
    const n1 = typeof v1 === 'string' ? v1.trim().toLowerCase() : v1;
    const n2 = typeof v2 === 'string' ? v2.trim().toLowerCase() : v2;
    if (n1 !== n2) {
      diffs.push({ field, pass1Value: v1, pass2Value: v2 });
    }
  }
  return { hasDifferences: diffs.length > 0, diffs };
}
