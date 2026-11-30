import {
  buildEngineExplanationText,
  type QuoteEvaluationResult,
} from '@/lib/economics-engine';

/**
 * Thu thập mọi con số hợp lệ xuất hiện trong output của economics-engine (và trần chuyển hôm nay nếu có).
 */
export function collectAllowedNumbersFromEngineOutput(
  evaluation: QuoteEvaluationResult,
  maxCashToday?: number | null
): number[] {
  const set = new Set<number>();

  const pushNumber = (val: unknown) => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return;
    set.add(val);
    set.add(Math.abs(val));
    set.add(Math.round(val));
    set.add(Math.round(Math.abs(val)));
    set.add(Number(val.toFixed(1)));
    set.add(Number(val.toFixed(2)));
    set.add(Number(Math.abs(val).toFixed(1)));
    set.add(Number(Math.abs(val).toFixed(2)));
  };

  const walk = (node: unknown) => {
    if (node === null || node === undefined) return;
    if (typeof node === 'number') {
      pushNumber(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === 'object') {
      for (const value of Object.values(node as Record<string, unknown>)) {
        walk(value);
      }
    }
  };

  walk(evaluation);
  if (maxCashToday !== undefined && maxCashToday !== null) {
    pushNumber(maxCashToday);
  }

  return Array.from(set);
}

/**
 * Bóc mọi con số từ văn bản giải thích theo định dạng Việt Nam / quốc tế (hàng nghìn bằng . hoặc ,, thập phân bằng , hoặc .).
 */
export function extractNumbersFromProse(text: string): number[] {
  if (!text.trim()) return [];
  // Bỏ qua các chuỗi ngày ISO YYYY-MM-DD để không hiểu nhầm thành 3 số rời rạc
  const textWithoutIsoDates = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  const tokens = textWithoutIsoDates.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const results: number[] = [];

  for (const rawTok of tokens) {
    let parsed: number | null = null;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(rawTok)) {
      // Định dạng Việt Nam: 4.872.000 hoặc 49.161,192
      const normalized = rawTok.replace(/\./g, '').replace(',', '.');
      parsed = Number(normalized);
    } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(rawTok)) {
      // Định dạng Anh: 4,872,000 hoặc 49,161.192
      const normalized = rawTok.replace(/,/g, '');
      parsed = Number(normalized);
    } else if (/^\d+,\d{1,4}$/.test(rawTok)) {
      // Số thập phân dùng dấu phẩy: 1,5% hoặc 1,2%
      parsed = Number(rawTok.replace(',', '.'));
    } else if (/^\d+\.\d{1,4}$/.test(rawTok)) {
      // Số thập phân dùng dấu chấm (trừ khi đúng 3 chữ số sau dấu chấm của hàng nghìn kiểu 520.000)
      if (/^\d{1,3}\.\d{3}$/.test(rawTok)) {
        parsed = Number(rawTok.replace(/\./g, ''));
      } else {
        parsed = Number(rawTok);
      }
    } else {
      parsed = Number(rawTok.replace(/[.,]/g, ''));
    }

    if (parsed !== null && Number.isFinite(parsed)) {
      results.push(parsed);
    }
  }

  return results;
}

export interface ExplanationVerificationOutcome {
  accepted: boolean;
  source: 'ai_verified' | 'engine_fallback';
  text: string;
  blockedNumbers: number[];
}

/**
 * Cổng kiểm số giải thích của AI (Mục 6.2 [AI 5], 6.3 bước 8, Ca 16):
 * Mọi con số xuất hiện trong lời giải thích do AI viết BẮT BUỘC phải có trong output của economics-engine.
 * Nếu phát hiện dù chỉ 1 số không khớp -> chặn hiển thị lời giải thích của AI và trả về câu dựng sẵn từ engine.
 */
export function verifyAiExplanation(params: {
  aiText: string | null | undefined;
  evaluation: QuoteEvaluationResult;
  maxCashToday?: number | null;
}): ExplanationVerificationOutcome {
  const fallbackText = buildEngineExplanationText(params.evaluation, params.maxCashToday);
  const raw = (params.aiText ?? '').trim();

  if (!raw) {
    return {
      accepted: false,
      source: 'engine_fallback',
      text: fallbackText,
      blockedNumbers: [],
    };
  }

  const allowedNumbers = collectAllowedNumbersFromEngineOutput(
    params.evaluation,
    params.maxCashToday
  );
  const citedNumbers = extractNumbersFromProse(raw);
  const blockedNumbers: number[] = [];

  for (const cited of citedNumbers) {
    const isPresentInEngine = allowedNumbers.some((allowed) => {
      if (Math.abs(allowed - cited) <= 1e-6) return true;
      if (Number.isInteger(cited) && Math.abs(Math.round(allowed) - cited) === 0) return true;
      return false;
    });
    if (!isPresentInEngine) {
      blockedNumbers.push(cited);
    }
  }

  if (blockedNumbers.length > 0) {
    return {
      accepted: false,
      source: 'engine_fallback',
      text: fallbackText,
      blockedNumbers,
    };
  }

  return {
    accepted: true,
    source: 'ai_verified',
    text: raw,
    blockedNumbers: [],
  };
}
