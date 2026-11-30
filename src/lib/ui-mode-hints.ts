export type UiMode = 'basic' | 'full' | 'advanced';

export interface SuggestFullModeInput {
  uiMode: UiMode;
  batchCount: number;
  maxQuotesInAnyBatch: number;
  hasForeignCurrencyQuote: boolean;
  clickedAdvancedToggle: boolean;
  dismissedHints: string[];
}

export const FULL_MODE_HINT_KEY = 'suggest_full_mode';
export const ADVANCED_MODE_HINT_KEY = 'suggest_advanced_mode';

export function normalizeUiMode(raw: unknown): UiMode {
  if (raw === 'basic' || raw === 'full' || raw === 'advanced') return raw;
  return 'full';
}

/**
 * Trả về chế độ giao diện hiệu lực cho mọi người dùng (luôn là 'full', bỏ qua user_profiles.ui_mode và không ghi DB).
 */
export function getEffectiveUiMode(_raw?: unknown): UiMode {
  void _raw;
  return 'full';
}

/**
 * Quy tắc mở Chế độ Chuyên sâu (Mục 7G):
 * Chỉ gợi ý khi người dùng đã trải qua bước chứng từ đối chiếu và có hoạt động sau chốt, không tự ép chuyển.
 */
export function shouldSuggestAdvancedMode(input: {
  currentMode: UiMode;
  hasReconciledDocument: boolean;
  hasPostFinalizeActivity: boolean;
  multiBatchCount: number;
  dismissedHints?: string[];
}): boolean {
  if (input.currentMode === 'advanced') return false;
  if (input.dismissedHints?.includes(ADVANCED_MODE_HINT_KEY)) return false;
  return (
    input.hasReconciledDocument &&
    input.hasPostFinalizeActivity &&
    input.multiBatchCount >= 2
  );
}

/**
 * Quy tắc gợi ý chuyển từ chế độ Cơ bản sang Đầy đủ (Mục 7G):
 * Chỉ gợi ý (không ép, không tự đổi khi đang thao tác) khi thỏa một trong các tín hiệu sử dụng thực tế.
 */
export function shouldSuggestFullMode(input: SuggestFullModeInput): boolean {
  if (input.uiMode !== 'basic') return false;
  if (input.dismissedHints.includes(FULL_MODE_HINT_KEY)) return false;

  return (
    input.batchCount >= 3 ||
    input.maxQuotesInAnyBatch >= 2 ||
    input.hasForeignCurrencyQuote ||
    input.clickedAdvancedToggle
  );
}

/**
 * Giải thích công thức bằng chữ (Luật A & Mục 7G: không điền số vào ví dụ).
 */
export const PROCUREMENT_CONCEPT_FORMULAS: readonly {
  term: string;
  formula: string;
  meaning: string;
}[] = [
  {
    term: 'MOQ (Số lượng tối thiểu)',
    formula: 'Số lượng đặt thực tế = Số lớn hơn giữa (Lượng cần nhập) và (MOQ xưởng yêu cầu)',
    meaning: 'Nếu xưởng yêu cầu MOQ cao hơn lượng cần bán, phần chênh là hàng phải ôm thêm vào kho.',
  },
  {
    term: 'Tiền cọc & Phải chuyển hôm nay',
    formula: 'Phải chuyển hôm nay = tiền cọc + phí mua hộ trả trước + khoản trả trước khác',
    meaning: 'Cần so tiền phải chuyển hôm nay với số tiền tối đa bạn có thể chuyển trong ngày.',
  },
  {
    term: 'Giá vốn dạng khoảng & Dự phòng',
    formula: 'Khoảng giá vốn = từ phần đã xác nhận đến khi cộng thêm khoản ước tính và dự phòng',
    meaning: 'Khoản chưa rõ không tính bằng 0 mà đưa phương án vào mục chờ xác nhận.',
  },
  {
    term: 'Cân quy đổi (Volumetric weight)',
    formula: 'Cân quy đổi (kg) = (Dài × Rộng × Cao tính bằng cm) ÷ Hệ số do hãng nêu',
    meaning: 'Nếu chưa rõ cách tính cân, bảng hiện cả 2 trường hợp để bạn hỏi lại hãng.',
  },
];
