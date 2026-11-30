// src/lib/privacy-sanitizer.ts

export interface SanitizeResult {
  sanitizedText: string;
  maskedPhoneCount: number;
  maskedEmailCount: number;
  maskedBankAccountCount: number;
}

const NON_BANK_CODE_KEYWORD_REGEX =
  /(?:订单号|运单号|单号|条码|条形码|\bbarcode\b|\bean(?:\s*-?\s*\d+)?\b|\bsku\b|mã\s*đơn(?:\s*hàng)?|\btracking(?:\s*(?:no|number|code|#))?\b)/i;

function countAsciiDigits(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 48 && code <= 57) count += 1;
  }
  return count;
}

/**
 * Tự động phát hiện và che SĐT, Email, Số tài khoản ngân hàng (Việt/Anh/Trung) trước khi gửi tới Gemini API
 * và trước khi hiển thị bản gốc đối chiếu.
 */
export function sanitizePIIBeforeAI(rawText: string): SanitizeResult {
  if (!rawText) {
    return {
      sanitizedText: '',
      maskedPhoneCount: 0,
      maskedEmailCount: 0,
      maskedBankAccountCount: 0,
    };
  }

  let maskedPhoneCount = 0;
  let maskedEmailCount = 0;
  let maskedBankAccountCount = 0;

  // 0. Chuẩn hóa Unicode NFKC (đổi '：' toàn chiều rộng -> ':', chữ số toàn chiều rộng -> ASCII)
  let sanitizedText = rawText.normalize('NFKC');

  // 1. Che địa chỉ Email
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  sanitizedText = sanitizedText.replace(emailRegex, () => {
    maskedEmailCount += 1;
    return '[EMAIL_ĐÃ_ẨN]';
  });

  // 2. Che Số điện thoại Việt Nam (03x, 05x, 07x, 08x, 09x hoặc +84 ... kèm khoảng trắng/gạch/chấm)
  const vnPhoneRegex = /(?<!\d)(?:\+84[ \t.-]*|0)(?:3|5|7|8|9)(?:[ \t.-]*\d){8}(?!\d)/g;
  sanitizedText = sanitizedText.replace(vnPhoneRegex, () => {
    maskedPhoneCount += 1;
    return '[SĐT_ĐÃ_ẨN]';
  });

  // 3. Che Mã số thuế (税号, 纳税人识别号) và số định danh cá nhân (身份证号) tiếng Trung
  const zhTaxIdRegex =
    /((?:纳税人识别号|税号)(?:[ \t]*[:.\-][ \t]*|[ \t]*))(?<![A-Za-z0-9])([0-9A-Za-z](?:[ \t-]*[0-9A-Za-z]){8,24})(?![A-Za-z0-9])/g;
  sanitizedText = sanitizedText.replace(
    zhTaxIdRegex,
    (fullMatch, prefix: string, rawCode: string) => {
      if (countAsciiDigits(rawCode) < 9) return fullMatch;
      return `${prefix}[MST_ĐÃ_ẨN]`;
    }
  );

  const zhCitizenIdRegex =
    /(身份证号(?:[ \t]*[:.\-][ \t]*|[ \t]*))(?<![A-Za-z0-9])(\d(?:[ \t-]*\d){13,17}[Xx]?)(?![A-Za-z0-9])/g;
  sanitizedText = sanitizedText.replace(
    zhCitizenIdRegex,
    (fullMatch, prefix: string, rawId: string) => {
      const digits = countAsciiDigits(rawId);
      if (digits < 14 || digits > 18) return fullMatch;
      return `${prefix}[CCCD_ĐÃ_ẨN]`;
    }
  );

  // 4. Che Số tài khoản ngân hàng (có từ khóa Việt/Anh hoặc tiếng Trung trước, hoặc tên ngân hàng sau)
  const bankNames =
    '(?:vietcombank|vcb|techcombank|tcb|mbbank|mb|acb|bidv|vietinbank|ctg|vpbank|tpbank|agribank|sacombank|stb|hdbank|vib|ocb|msb|shb|seabank|eximbank|namabank|abbank|vietbank|cake|timo)';
  const vnBankPrefixRegex = new RegExp(
    `(\\b(?:stk|số\\s*tk|tk|số\\s*tài\\s*khoản|tài\\s*khoản|account|(?:ngân\\s*hàng\\s+)?${bankNames})(?:\\s+(?:ngân\\s*hàng\\s+)?${bankNames})?(?:[ \\t:.-]+(?:là[ \\t:.-]+)?|[ \\t]*[:.-][ \\t]*))(?<![A-Za-z0-9])(\\d(?:[ \\t-]*\\d)*)(?![0-9])`,
    'gi'
  );
  sanitizedText = sanitizedText.replace(
    vnBankPrefixRegex,
    (fullMatch, prefix: string, rawDigits: string) => {
      const digitCount = countAsciiDigits(rawDigits);
      if (digitCount < 8 || digitCount > 25) return fullMatch;
      maskedBankAccountCount += 1;
      return `${prefix}[STK_ĐÃ_ẨN]`;
    }
  );

  const zhBankPrefixRegex =
    /((?:(?:收款账号|收款账户|银行账号|银行账户|对公账户|银行卡|账号|账户|卡号)(?:[ \t]*[:.\-][ \t]*|[ \t]*)|开户行(?:[ \t]*[:.\-][ \t]*|[ \t]*)(?:[\u4e00-\u9fffA-Za-z]{2,15}[ \t]+)?))(?<![A-Za-z0-9])(\d(?:[ \t-]*\d)*)(?![0-9])/g;
  sanitizedText = sanitizedText.replace(
    zhBankPrefixRegex,
    (fullMatch, prefix: string, rawDigits: string) => {
      if (NON_BANK_CODE_KEYWORD_REGEX.test(prefix)) return fullMatch;
      const digitCount = countAsciiDigits(rawDigits);
      if (digitCount < 9 || digitCount > 25) return fullMatch;
      maskedBankAccountCount += 1;
      return `${prefix}[STK_ĐÃ_ẨN]`;
    }
  );

  const bankSuffixRegex = new RegExp(
    `(?<![A-Za-z0-9])(\\d(?:[ \\t-]*\\d)*)([ \\t]*(?:-|–|,|\\(|của)?[ \\t]*(?:ngân\\s*hàng\\s+)?${bankNames}\\b)`,
    'gi'
  );
  sanitizedText = sanitizedText.replace(
    bankSuffixRegex,
    (fullMatch, rawDigits: string, suffix: string) => {
      const digitCount = countAsciiDigits(rawDigits);
      if (digitCount < 8 || digitCount > 25) return fullMatch;
      maskedBankAccountCount += 1;
      return `[STK_ĐÃ_ẨN]${suffix}`;
    }
  );

  // 5. Lưới an toàn: chuỗi 12-25 chữ số liền (cho phép dấu cách/gạch) trừ khi đứng cạnh mã đơn/vận đơn/mã vạch/SKU/tracking
  const longDigitClusterRegex = /(?<![A-Za-z0-9])(\d(?:[ \t-]*\d)*)(?![A-Za-z0-9])/g;
  sanitizedText = sanitizedText.replace(
    longDigitClusterRegex,
    (fullMatch, rawDigits: string, offset: number, wholeText: string) => {
      const digitCount = countAsciiDigits(rawDigits);
      if (digitCount < 12 || digitCount > 25) return fullMatch;

      const beforeSlice = wholeText.slice(Math.max(0, offset - 32), offset);
      const beforeSegment = beforeSlice.split(/[\r\n,，;；。|]/).pop() ?? '';

      const afterStart = offset + fullMatch.length;
      const afterSlice = wholeText.slice(afterStart, Math.min(wholeText.length, afterStart + 28));
      const afterSegment = afterSlice.split(/[\r\n,，;；。|]/)[0] ?? '';

      if (
        NON_BANK_CODE_KEYWORD_REGEX.test(beforeSegment) ||
        NON_BANK_CODE_KEYWORD_REGEX.test(afterSegment)
      ) {
        return fullMatch;
      }

      maskedBankAccountCount += 1;
      return '[STK_ĐÃ_ẨN]';
    }
  );

  return {
    sanitizedText,
    maskedPhoneCount,
    maskedEmailCount,
    maskedBankAccountCount,
  };
}

export interface ExtractionConsentCheckInput {
  rawText: string;
  hasFile: boolean;
  filePiiRedactedConfirmed: boolean;
}

export interface ExtractionConsentCheckResult {
  allowed: boolean;
  error: string | null;
}

/**
 * Giai đoạn 0.6 & Luật F: Khi có tệp ảnh hoặc PDF, bắt buộc người dùng xác nhận
 * "Tôi đã che thông tin cá nhân" trước khi gửi lên AI.
 */
export function validateExtractionInputConsent(
  input: ExtractionConsentCheckInput
): ExtractionConsentCheckResult {
  if (!input.rawText.trim() && !input.hasFile) {
    return {
      allowed: false,
      error: 'Chưa có nội dung báo giá để phân tích.',
    };
  }
  if (input.hasFile && !input.filePiiRedactedConfirmed) {
    return {
      allowed: false,
      error: 'Vui lòng đánh dấu xác nhận "Tôi đã che thông tin cá nhân" trên ảnh hoặc PDF trước khi gửi AI.',
    };
  }
  return { allowed: true, error: null };
}

/**
 * Luật F & Phase 1B.8: Tên bên nhận tiền TUYỆT ĐỐI không được chứa số tài khoản ngân hàng.
 * Nếu phát hiện chuỗi số >= 6 chữ số (STK/IBAN/số thẻ) hoặc từ khóa TK/STK -> từ chối và loại bỏ phần số.
 */
export function sanitizePayeeNameWithoutBankAccount(input: string | null | undefined): {
  payeeName: string | null;
  rejectedBankAccount: boolean;
  error: string | null;
} {
  if (!input || !input.trim()) {
    return { payeeName: null, rejectedBankAccount: false, error: null };
  }

  const trimmed = input.trim();
  const aiMask = sanitizePIIBeforeAI(trimmed);
  const hasLongDigitCluster = /\d{6,}/.test(trimmed);

  if (aiMask.maskedBankAccountCount > 0 || aiMask.maskedPhoneCount > 0 || hasLongDigitCluster) {
    const scrubbed = aiMask.sanitizedText.replace(/\d{6,}/g, '[ĐÃ_LOẠI_SỐ]').trim();
    return {
      payeeName: scrubbed || null,
      rejectedBankAccount: true,
      error:
        'Tuyệt đối không nhập số tài khoản ngân hàng hoặc SĐT vào Tên bên nhận tiền — chỉ ghi tên người hoặc tên công ty.',
    };
  }

  return {
    payeeName: trimmed,
    rejectedBankAccount: false,
    error: null,
  };
}
