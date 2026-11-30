/**
 * Tiện ích định dạng số có dấu phẩy ngăn cách hàng nghìn cho các ô nhập tiền/số lượng.
 */
import { parseLocaleNumber } from '@/lib/parse-locale-number';

export { parseLocaleNumber };

export function sanitizeRawNumericString(
  input: string,
  options: { allowDecimal?: boolean; allowNegative?: boolean } = {}
): string {
  const { allowDecimal = true, allowNegative = false } = options;
  const trimmed = input.replace(/,/g, '').replace(/\s+/g, '');
  if (!trimmed) return '';

  let negative = false;
  let rest = trimmed;
  if (allowNegative && rest.startsWith('-')) {
    negative = true;
    rest = rest.slice(1);
  }
  rest = rest.replace(/-/g, '');

  if (!allowDecimal) {
    const digitsOnly = rest.replace(/\D/g, '');
    if (!digitsOnly) return negative ? '-' : '';
    return (negative ? '-' : '') + digitsOnly;
  }

  let out = '';
  let seenDot = false;
  for (const ch of rest) {
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '.' && !seenDot) {
      seenDot = true;
      out += out === '' ? '0.' : '.';
    }
  }
  if (!out) return negative ? '-' : '';
  return (negative ? '-' : '') + out;
}

export function formatNumberWithCommas(
  rawValue: string | number | null | undefined,
  options: { allowDecimal?: boolean; allowNegative?: boolean } = {}
): string {
  const { allowDecimal = true, allowNegative = false } = options;
  if (rawValue === null || rawValue === undefined) return '';
  const str = typeof rawValue === 'number'
    ? Number.isFinite(rawValue)
      ? String(rawValue)
      : ''
    : String(rawValue);
  if (str.trim() === '') return '';
  if (allowNegative && str.trim() === '-') return '-';

  const parsed = parseLocaleNumber(str);
  let clean: string;
  if (parsed !== null) {
    let val = parsed;
    if (!allowNegative && val < 0) val = Math.abs(val);
    if (!allowDecimal) val = Math.trunc(val);
    clean = String(val);
  } else {
    clean = sanitizeRawNumericString(str, options);
  }
  if (!clean || clean === '-') return clean;
  if (clean.includes('e') || clean.includes('E')) return clean;

  const isNeg = clean.startsWith('-');
  const unsigned = isNeg ? clean.slice(1) : clean;
  const dotIdx = unsigned.indexOf('.');
  const intPart = dotIdx >= 0 ? unsigned.slice(0, dotIdx) : unsigned;
  const decPart = dotIdx >= 0 ? unsigned.slice(dotIdx) : '';

  const normalizedInt = intPart.replace(/^0+(?=\d)/, '');
  const groupedInt = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  return (isNeg ? '-' : '') + groupedInt + decPart;
}

export function countNumericTokensBeforeCaret(text: string, caretPos: number): number {
  let count = 0;
  const limit = Math.max(0, Math.min(caretPos, text.length));
  for (let i = 0; i < limit; i += 1) {
    const ch = text[i];
    if ((ch >= '0' && ch <= '9') || ch === '.' || ch === '-') {
      count += 1;
    }
  }
  return count;
}

export function findCaretAfterNumericTokens(formatted: string, tokenCount: number): number {
  if (tokenCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    const ch = formatted[i];
    if ((ch >= '0' && ch <= '9') || ch === '.' || ch === '-') {
      seen += 1;
      if (seen >= tokenCount) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}

/**
 * Định dạng hiển thị cho phần lời giải thích (sau khi guard đã kiểm khớp số):
 * chỉ thêm dấu chấm phân cách nghìn kiểu vi-VN cho số nguyên >= 5 chữ số đứng cạnh đơn vị tiền ('đồng', 'đ', 'VND', 'VNĐ').
 * Không đụng năm (4 chữ số), ngày tháng, mã đơn hay số điện thoại bắt đầu bằng 0.
 */
export function formatExplanationDisplay(text: string): string {
  if (!text) return text;
  return text.replace(
    /(?<![\p{L}\p{N}.,/])([1-9]\d{4,})(?=\s*(?:đồng|VNĐ|VND|đ)(?![\p{L}\p{N}]))/gu,
    (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  );
}
