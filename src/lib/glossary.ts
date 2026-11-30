export interface GlossaryEntry {
  term: string;
  language: 'zh' | 'en';
  meaningVi: string;
  noteVi: string;
  triggersQuestion?: string;
}

/**
 * Bảng thuật ngữ nhập hàng Trung & Anh (Mục 7A & 9.4 mục 3):
 * Giúp người dùng đọc nhanh báo giá nước ngoài và gắn câu hỏi khi gặp từ dễ gây hiểu nhầm (包邮, DDP, 含税...).
 */
export const PROCUREMENT_GLOSSARY: readonly GlossaryEntry[] = [
  {
    term: '起订量',
    language: 'zh',
    meaningVi: 'MOQ (Số lượng tối thiểu)',
    noteVi: 'Số lượng thấp nhất xưởng nhận lên đơn ở mức giá chào.',
  },
  {
    term: '包邮',
    language: 'zh',
    meaningVi: 'Miễn phí vận chuyển (Bao ship)',
    noteVi: 'Thường chỉ miễn phí ship nội địa tới kho Trung Quốc, KHÔNG tự đồng nghĩa miễn phí về Việt Nam.',
    triggersQuestion: 'Miễn phí ship đến đâu, tới kho nào?',
  },
  {
    term: '含税',
    language: 'zh',
    meaningVi: 'Đã gồm thuế',
    noteVi: 'Cần xác nhận rõ đã gồm loại thuế nào (thuế nội địa xuất hóa đơn hay thuế nhập khẩu) và có hóa đơn hay không.',
    triggersQuestion: 'Giá 含税 đã gồm loại thuế nào và có xuất hóa đơn chứng từ kèm theo không?',
  },
  {
    term: '不含税',
    language: 'zh',
    meaningVi: 'Chưa gồm thuế',
    noteVi: 'Nếu cần xuất hóa đơn hoặc khai báo thuế, chi phí sẽ phát sinh thêm.',
  },
  {
    term: '定金',
    language: 'zh',
    meaningVi: 'Tiền đặt cọc',
    noteVi: 'Cần xác nhận tỷ lệ % cọc tính trên tiền hàng hay trên tổng thanh toán và điều kiện hoàn/phạt cọc.',
  },
  {
    term: '尾款',
    language: 'zh',
    meaningVi: 'Phần tiền thanh toán còn lại',
    noteVi: 'Kiểm tra thời điểm phải trả phần còn lại (trước khi xưởng xuất hàng hay sau khi nhận).',
  },
  {
    term: '现货',
    language: 'zh',
    meaningVi: 'Hàng có sẵn tại kho',
    noteVi: 'Xác nhận thời điểm xuất kho thực tế để tính đúng ngày hàng về.',
  },
  {
    term: '出厂价',
    language: 'zh',
    meaningVi: 'Giá tại xưởng (EXW)',
    noteVi: 'Chưa bao gồm ship nội địa ra kho gom và chưa bao gồm cước quốc tế.',
  },
  {
    term: '货期',
    language: 'zh',
    meaningVi: 'Thời gian chuẩn bị / sản xuất hàng (Lead time)',
    noteVi: 'Thường tính bằng ngày làm việc, chưa gồm thời gian vận chuyển.',
  },
  {
    term: '箱规',
    language: 'zh',
    meaningVi: 'Quy cách đóng thùng (kích thước & số cái/thùng)',
    noteVi: 'Dùng để kiểm tra cân quy đổi thể tích và hệ số quy đổi đơn vị.',
  },
  {
    term: 'MOQ',
    language: 'en',
    meaningVi: 'Số lượng đặt tối thiểu (Minimum Order Quantity)',
    noteVi: 'Nếu nhỏ hơn MOQ thường tăng đơn giá hoặc xưởng không nhận đơn.',
  },
  {
    term: 'EXW',
    language: 'en',
    meaningVi: 'Giao tại xưởng (Ex Works)',
    noteVi: 'Người mua tự chịu toàn bộ chi phí lấy hàng từ cửa xưởng về tới kho shop.',
  },
  {
    term: 'FOB',
    language: 'en',
    meaningVi: 'Giao lên tàu tại cảng xuất (Free On Board)',
    noteVi: 'Đã gồm chi phí tới cảng xuất, chưa gồm cước chặng chính và chi phí nhận hàng tại Việt Nam.',
  },
  {
    term: 'DDP',
    language: 'en',
    meaningVi: 'Giao hàng đã nộp thuế tới điểm chỉ định (Delivered Duty Paid)',
    noteVi: 'Cần xác nhận rõ phạm vi DDP gồm những thuế phí nào và giao tới kho nào tại Việt Nam.',
    triggersQuestion: 'Xác nhận rõ phạm vi DDP gồm thuế phí gì và giao tới địa chỉ kho nào?',
  },
  {
    term: 'Free shipping',
    language: 'en',
    meaningVi: 'Miễn phí vận chuyển',
    noteVi: 'Cần làm rõ chỉ miễn phí nội địa nước xuất hay về tận kho tại Việt Nam.',
    triggersQuestion: 'Miễn phí ship đến đâu, tới kho nào?',
  },
  {
    term: 'Lead time',
    language: 'en',
    meaningVi: 'Thời gian sản xuất / xử lý trước khi giao',
    noteVi: 'Không phải ngày hàng có thể bán tại kho shop.',
  },
  {
    term: 'Volumetric weight',
    language: 'en',
    meaningVi: 'Cân nặng quy đổi theo thể tích kiện',
    noteVi: 'Thường tính bằng Dài × Rộng × Cao (cm) chia hệ số do hãng vận chuyển quy định.',
  },
];

export function detectGlossaryTerms(text: string): GlossaryEntry[] {
  if (!text.trim()) return [];
  const lower = text.toLowerCase();
  const matched: GlossaryEntry[] = [];

  for (const entry of PROCUREMENT_GLOSSARY) {
    if (entry.language === 'zh') {
      if (text.includes(entry.term)) {
        matched.push(entry);
      }
    } else {
      const escaped = entry.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`\\b${escaped}\\b`, 'i');
      if (re.test(lower)) {
        matched.push(entry);
      }
    }
  }

  return matched;
}

export interface LanguageAndCurrencyHint {
  detectedLanguage: 'vi' | 'zh' | 'en' | 'unknown';
  detectedCurrency: string | null;
}

const VI_DIACRITIC_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const CJK_CHAR_RE = /[\u4e00-\u9fff]/;

/**
 * Đọc ngôn ngữ và tiền tệ trực tiếp từ nội dung báo giá (Mục 9.4 & Ca 14, 19).
 * Tuyệt đối KHÔNG tự mặc định tiếng Trung hay đồng CNY/NDT khi nội dung không nêu.
 */
export function detectLanguageAndCurrencyHint(text: string): LanguageAndCurrencyHint {
  const clean = text.trim();
  if (!clean) {
    return { detectedLanguage: 'unknown', detectedCurrency: null };
  }

  let detectedLanguage: LanguageAndCurrencyHint['detectedLanguage'] = 'unknown';
  if (CJK_CHAR_RE.test(clean)) {
    detectedLanguage = 'zh';
  } else if (VI_DIACRITIC_RE.test(clean) || /\b(?:xưởng|báo giá|đặt cọc|phí ship|số lượng|cái|đơn giá)\b/i.test(clean)) {
    detectedLanguage = 'vi';
  } else if (/[a-zA-Z]{2,}/.test(clean)) {
    detectedLanguage = 'en';
  }

  let detectedCurrency: string | null = null;
  if (/\bUSD\b/i.test(clean) || /\$\s*\d|\d\s*\$/.test(clean)) {
    detectedCurrency = 'USD';
  } else if (/\b(?:EUR)\b/i.test(clean) || /€/.test(clean)) {
    detectedCurrency = 'EUR';
  } else if (/\b(?:GBP)\b/i.test(clean) || /£/.test(clean)) {
    detectedCurrency = 'GBP';
  } else if (/\b(?:THB|BAHT)\b/i.test(clean) || /฿/.test(clean)) {
    detectedCurrency = 'THB';
  } else if (/\b(?:KRW)\b/i.test(clean) || /₩/.test(clean)) {
    detectedCurrency = 'KRW';
  } else if (/\b(?:JPY)\b/i.test(clean) || /円/.test(clean)) {
    detectedCurrency = 'JPY';
  } else if (/\b(?:CNY|RMB|NDT)\b/i.test(clean) || /[元块]|¥/.test(clean)) {
    detectedCurrency = 'CNY';
  } else if (/\b(?:VND|VNĐ)\b/i.test(clean) || /\d\s*(?:đ|k|tr|triệu)\b/i.test(clean)) {
    detectedCurrency = 'VND';
  }

  return { detectedLanguage, detectedCurrency };
}
