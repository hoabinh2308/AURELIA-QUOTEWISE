import { sanitizePIIBeforeAI } from '@/lib/privacy-sanitizer';
import type { ShopMemoryRecord } from '@/types/database';

export type RfqStage =
  | 'factory'
  | 'consolidation_hub'
  | 'customs_freight'
  | 'shop_delivery';

export type RfqLanguage = 'vi' | 'en' | 'zh';

export interface MarketDocumentChecklist {
  marketCode: string;
  marketLabel: string;
  questions: Array<{
    key: string;
    prompt: string;
    answerPlaceholder: string;
  }>;
  legalDisclaimer: string;
}

const MARKET_CHECKLIST_DISCLAIMER =
  'Chỉ liệt kê mục cần hỏi dưới dạng ô trống — không kết luận nghĩa vụ thuế, hải quan hoặc hợp quy.';

const MARKET_QUESTION_MAP: Record<
  string,
  { marketLabel: string; questions: MarketDocumentChecklist['questions'] }
> = {
  VN: {
    marketLabel: 'Nhập hàng trong nước (Việt Nam)',
    questions: [
      {
        key: 'vn_invoice_vat',
        prompt: 'Bên bán có xuất hóa đơn GTGT hay hóa đơn bán hàng trực tiếp không? Giá báo đã gồm hay chưa gồm thuế?',
        answerPlaceholder: 'Ghi câu trả lời đã xác nhận + người nói',
      },
      {
        key: 'vn_origin_conformity',
        prompt: 'Mặt hàng có giấy công bố hợp quy / chứng từ nguồn gốc xuất xứ hay tem nhãn theo quy định lưu thông không?',
        answerPlaceholder: 'Ghi chứng từ có sẵn / thiếu',
      },
      {
        key: 'vn_freight_handover',
        prompt: 'Giao qua chành xe hay đơn vị chuyển phát? Bên nào chịu phí ship nội tỉnh / bốc xếp?',
        answerPlaceholder: 'Ghi chặng và bên chịu phí',
      },
    ],
  },
  CN: {
    marketLabel: 'Nhập hàng Trung Quốc',
    questions: [
      {
        key: 'cn_incoterm_warehouse',
        prompt: 'Giá xưởng là xuất xưởng (EXW) hay đã gồm ship nội địa tới kho gom tại [tên thành phố/kho]?',
        answerPlaceholder: 'Ghi rõ điểm nhận giá',
      },
      {
        key: 'cn_tax_export_scope',
        prompt: 'Báo giá "含税" (nếu có) là thuế nội địa 1688/nhà máy hay chứng từ thông quan chính ngạch?',
        answerPlaceholder: 'Không tự suy luận, ghi xác nhận từ xưởng/line',
      },
      {
        key: 'cn_packaging_volumetric',
        prompt: 'Kích thước thùng sau đóng kiện và hệ số chia cân quy đổi bên vận chuyển áp dụng là bao nhiêu?',
        answerPlaceholder: 'Ghi rõ quy cách thùng & hệ số hãng nêu',
      },
      {
        key: 'cn_sub_label_conformity',
        prompt: 'Nếu nhập bán sàn TMĐT VN, hàng cần gắn tem phụ / giấy tờ nguồn gốc ở xưởng hay về kho mới xử lý?',
        answerPlaceholder: 'Ghi phương án & chi phí phát sinh nếu có',
      },
    ],
  },
  US: {
    marketLabel: 'Nhập hàng Mỹ / Châu Âu (USD/EUR)',
    questions: [
      {
        key: 'us_forwarder_leg',
        prompt: 'Đơn vị bán giao tới địa chỉ forwarder bang nào, có phụ phí nội địa / sales tax bang nhận hàng không?',
        answerPlaceholder: 'Ghi phí từng chặng (ô trống)',
      },
      {
        key: 'us_unit_conversion',
        prompt: 'Đơn vị cân/kích thước theo lb/inch hay kg/cm? Trọng lượng quy đổi tính theo hệ số hãng nào?',
        answerPlaceholder: 'Ghi đơn vị và hệ số xác nhận',
      },
    ],
  },
  DEFAULT_FOREIGN: {
    marketLabel: 'Thị trường nước ngoài khác (Thái / Hàn / Nhật...)',
    questions: [
      {
        key: 'foreign_agent_fee',
        prompt: 'Đại lý order hộ / forwarder thu phí mua hộ (%) và tỷ giá ngoại tệ quy đổi theo nguồn nào ngày nào?',
        answerPlaceholder: 'Ghi biểu phí và nguồn tỷ giá',
      },
      {
        key: 'foreign_docs_gap',
        prompt: 'Bộ hồ sơ giao nhận gồm những chứng từ gì (Invoice, Packing List, C/O hoặc giấy tờ kiểm tra chuyên ngành)?',
        answerPlaceholder: 'Ghi danh mục giấy tờ đã xác nhận',
      },
    ],
  },
};

/**
 * Mục 9.4 & Giai đoạn 3.5: Tạo mẫu hỏi hồ sơ theo thị trường (ô trống, không số mặc định, không kết luận pháp lý).
 */
export function getMarketDocumentChecklist(input: {
  originCountryCode: string | null;
}): MarketDocumentChecklist {
  const code = (input.originCountryCode ?? '').trim().toUpperCase();
  const entry =
    code === 'VN'
      ? MARKET_QUESTION_MAP.VN
      : code === 'CN'
        ? MARKET_QUESTION_MAP.CN
        : code === 'US' || code === 'EU' || code === 'UK'
          ? MARKET_QUESTION_MAP.US
          : MARKET_QUESTION_MAP.DEFAULT_FOREIGN;

  return {
    marketCode: code || 'OTHER',
    marketLabel: entry.marketLabel,
    questions: entry.questions,
    legalDisclaimer: MARKET_CHECKLIST_DISCLAIMER,
  };
}

/**
 * Giai đoạn 3.5: Soạn yêu cầu báo giá theo chặng (copy-only, không tự gửi, che SĐT/STK).
 */
export function buildStageRfqMessage(input: {
  stage: RfqStage;
  language: RfqLanguage;
  productName: string;
  quantity: number | null;
  unitLabel: string;
  originCountryCode?: string | null;
  destinationWarehouse?: string | null;
  customNotes?: string | null;
}): {
  autoSent: false;
  stage: RfqStage;
  language: RfqLanguage;
  message: string;
} {
  const qtyPart =
    input.quantity !== null && input.quantity > 0
      ? `${input.quantity} ${input.unitLabel}`
      : `[tự điền số lượng] ${input.unitLabel}`;
  const item = sanitizePIIBeforeAI(input.productName).sanitizedText || '[tên sản phẩm]';
  const dest = input.destinationWarehouse
    ? sanitizePIIBeforeAI(input.destinationWarehouse).sanitizedText
    : '[kho nhận hàng]';
  const safeNotes = input.customNotes
    ? sanitizePIIBeforeAI(input.customNotes).sanitizedText
    : '';

  let message = '';

  if (input.language === 'zh') {
    const stageZh: Record<RfqStage, string> = {
      factory: `您好，请帮忙报价产品「${item}」，预计采购数量：${qtyPart}。请确认：(1) 阶梯单价与MOQ；(2) 是否含税（含哪些票据）与是否包邮到仓；(3) 包装箱规（长×宽×高cm及毛重kg）、定金比例及交货期。`,
      consolidation_hub: `您好，关于「${item}」（数量：${qtyPart}）送至集运仓的物流阶段，请确认国内段运费计算方式、到仓入库费及验货核对流程。`,
      customs_freight: `您好，请帮忙核算「${item}」（${qtyPart}）跨境运输及清关到${dest}的费用标准（按实重还是抛重、抛重除数、区间边界规则及生效日期）。`,
      shop_delivery: `您好，请确认货物「${item}」（${qtyPart}）从目的港/转运仓派送至${dest}的末端派送费、保险赔偿条款及签收证明要求。`,
    };
    message = stageZh[input.stage];
  } else if (input.language === 'en') {
    const stageEn: Record<RfqStage, string> = {
      factory: `Hello, please share a quotation for "${item}" (qty: ${qtyPart}). Please confirm: (1) MOQ & unit price tiers; (2) price basis (EXW/FOB/to warehouse) and whether tax/invoice is included; (3) carton dimensions, weight, deposit terms, and lead time.`,
      consolidation_hub: `Hello, for the consolidation hub leg of "${item}" (${qtyPart}), please specify domestic inbound freight, receiving/handling fee, and inspection checklist.`,
      customs_freight: `Hello, please quote freight and clearance from ${input.originCountryCode ?? 'origin'} to ${dest} for "${item}" (${qtyPart}), including actual vs volumetric weight rule (divisor), tier boundary rule, and validity date.`,
      shop_delivery: `Hello, please confirm final-mile delivery charges to ${dest}, declared value insurance coverage, and delivery proof requirements for "${item}" (${qtyPart}).`,
    };
    message = stageEn[input.stage];
  } else {
    const stageVi: Record<RfqStage, string> = {
      factory: `Chào anh/chị, bên mình cần báo giá mặt hàng "${item}" số lượng ${qtyPart}. Nhờ bên mình xác nhận rõ: (1) Đơn giá & MOQ; (2) Giá tại xưởng hay giao tới kho nào, đã gồm thuế/chứng từ gì; (3) Quy cách đóng thùng (cm/kg), tỷ lệ cọc & thời gian xuất xưởng.`,
      consolidation_hub: `Chào anh/chị, cho chặng vận chuyển về kho gom cho "${item}" (${qtyPart}), nhờ xác nhận giúp phí ship chặng nội địa, phí nhận/đóng kiện tại kho gom và kiểm đếm.`,
      customs_freight: `Chào anh/chị, nhờ báo biểu cước chi tiết chặng chính tuyến từ ${input.originCountryCode ?? 'nước xuất'} về ${dest} cho "${item}" (${qtyPart}): tính cân thực hay cân quy đổi (hệ số chia), quy tắc điểm biên bậc cước và thời hạn hiệu lực.`,
      shop_delivery: `Chào anh/chị, cho chặng giao về tận kho ${dest} (${item}, ${qtyPart}), nhờ xác nhận chi phí giao nhận cuối, hạn mức bảo hiểm/đền bù nếu thiếu hoặc vỡ và chứng từ bàn giao.`,
    };
    message = stageVi[input.stage];
  }

  if (safeNotes) {
    message = `${message}\nGhi chú thêm: ${safeNotes}`;
  }

  return {
    autoSent: false,
    stage: input.stage,
    language: input.language,
    message: sanitizePIIBeforeAI(message).sanitizedText,
  };
}

/**
 * Mục 6.2 #12: Lọc bộ nhớ theo shop (`shop_memories`) đã được chính chủ shop xác nhận,
 * khớp nhà cung cấp hoặc thị trường nguồn; chỉ gợi ý để người dùng bấm áp dụng thủ công.
 */
export function filterReusableShopMemories(input: {
  memories: ReadonlyArray<ShopMemoryRecord>;
  supplierName?: string | null;
  originCountryCode?: string | null;
}): {
  items: ShopMemoryRecord[];
  autoApplied: false;
  requiresUserApplyClick: true;
} {
  const normSupplier = (input.supplierName ?? '').trim().toLowerCase();
  const normCountry = (input.originCountryCode ?? '').trim().toUpperCase();

  const items = (input.memories ?? []).filter((m) => {
    if (!m.confirmed_by_user) return false;
    const mSup = (m.supplier_name ?? '').trim().toLowerCase();
    const mCountry = (m.origin_country_code ?? '').trim().toUpperCase();

    const supMatch =
      Boolean(normSupplier && mSup && (mSup.includes(normSupplier) || normSupplier.includes(mSup)));
    const countryMatch = Boolean(normCountry && mCountry && mCountry === normCountry);
    return supMatch || countryMatch;
  });

  return {
    items,
    autoApplied: false,
    requiresUserApplyClick: true,
  };
}
