/**
 * Hàm đọc số dùng chung cho toàn bộ ô nhập số trong QuoteWise (hỗ trợ cả định dạng Việt Nam và quốc tế).
 *
 * Quy tắc:
 * 1. Bỏ toàn bộ khoảng trắng.
 * 2. Có cả '.' và ',' -> dấu đứng sau cùng là dấu thập phân, dấu còn lại là phân cách hàng nghìn.
 * 3. Chỉ có một loại dấu và xuất hiện nhiều lần -> là phân cách hàng nghìn.
 * 4. Chỉ có một dấu xuất hiện đúng một lần:
 *    - Nếu theo sau là đúng 3 chữ số VÀ phần nguyên có 1–3 chữ số khác 0 (ví dụ '3,550', '3.550', '70.000')
 *      -> là phân cách hàng nghìn.
 *    - Còn lại ('18.5', '3,55', '3,5', '0,500') -> là dấu thập phân.
 */
export function parseLocaleNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }

  const stripped = raw.replace(/\s+/g, '');
  if (stripped === '') return null;

  let sign = '';
  let body = stripped;
  if (body.startsWith('-')) {
    sign = '-';
    body = body.slice(1);
  } else if (body.startsWith('+')) {
    body = body.slice(1);
  }

  if (body === '' || !/\d/.test(body)) return null;
  if (/[^0-9.,]/.test(body)) return null;
  if (/[.,]{2,}/.test(body)) return null;

  const dots = (body.match(/\./g) ?? []).length;
  const commas = (body.match(/,/g) ?? []).length;

  let normalized: string;

  if (dots === 0 && commas === 0) {
    normalized = body;
  } else if (dots > 0 && commas > 0) {
    const lastDot = body.lastIndexOf('.');
    const lastComma = body.lastIndexOf(',');
    if (lastDot > lastComma) {
      if (dots > 1) return null;
      normalized = body.replace(/,/g, '');
    } else {
      if (commas > 1) return null;
      normalized = body.replace(/\./g, '').replace(',', '.');
    }
  } else if (dots > 1 || commas > 1) {
    normalized = body.replace(/[.,]/g, '');
  } else {
    const [intPart, fracPart] = body.split(/[.,]/);
    const isThousandsSeparator =
      fracPart.length === 3 && /^[1-9]\d{0,2}$/.test(intPart);
    if (isThousandsSeparator) {
      normalized = intPart + fracPart;
    } else {
      normalized = `${intPart || '0'}.${fracPart}`;
    }
  }

  const parsed = Number(sign + normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Bảng tỷ giá tham chiếu mặc định (nếu có trong hệ thống).
 * Hiện hệ thống không gán sẵn tỷ giá mặc định cho các ngoại tệ khác ngoài khoảng kiểm tra CNY.
 */
export const DEFAULT_FX_RATES: Readonly<Record<string, number>> = {};

export const ABNORMAL_CNY_FX_WARNING =
  'Tỷ giá có vẻ bất thường, VND/CNY thường vài nghìn. Bạn kiểm tra lại?';

export interface AbnormalFxRateCheck {
  isAbnormal: boolean;
  message: string | null;
}

/**
 * Kiểm tra tỷ giá bất thường trước khi đưa vào phép tính:
 * - CNY: < 500 hoặc > 10,000 -> cảnh báo vàng, không đưa vào phép tính cho đến khi người dùng xác nhận.
 * - Các tiền tệ khác: dùng khoảng ±70% quanh tỷ giá mặc định nếu có trong DEFAULT_FX_RATES, nếu không thì bỏ qua.
 */
export function checkAbnormalFxRate(
  currency: string | null | undefined,
  fxRate: number | null | undefined
): AbnormalFxRateCheck {
  if (fxRate === null || fxRate === undefined || !Number.isFinite(fxRate) || fxRate <= 0) {
    return { isAbnormal: false, message: null };
  }

  const cur = (currency ?? '').trim().toUpperCase();
  if (!cur || cur === 'VND') {
    return { isAbnormal: false, message: null };
  }

  if (cur === 'CNY') {
    if (fxRate < 500 || fxRate > 10000) {
      return {
        isAbnormal: true,
        message: ABNORMAL_CNY_FX_WARNING,
      };
    }
    return { isAbnormal: false, message: null };
  }

  const defaultRate = DEFAULT_FX_RATES[cur];
  if (typeof defaultRate === 'number' && Number.isFinite(defaultRate) && defaultRate > 0) {
    const minRate = defaultRate * 0.3;
    const maxRate = defaultRate * 1.7;
    if (fxRate < minRate || fxRate > maxRate) {
      return {
        isAbnormal: true,
        message: `Tỷ giá ${cur} có vẻ bất thường so với mức tham chiếu. Bạn kiểm tra lại?`,
      };
    }
  }

  return { isAbnormal: false, message: null };
}
