/**
 * Chuẩn hóa đơn vị báo giá từ tiếng Trung sang đơn vị tiếng Việt cố định (KHÔNG dùng AI).
 * Đơn vị không nằm trong bảng ánh xạ thì giữ nguyên giá trị đã cắt khoảng trắng.
 */

export const FIXED_UNIT_ALIAS_MAP: Readonly<Record<string, string>> = {
  个: 'cái',
  只: 'cái',
  枚: 'cái',
  件: 'cái',
  套: 'bộ',
  组: 'bộ',
  箱: 'thùng',
  包: 'gói',
  盒: 'hộp',
  卷: 'cuộn',
  对: 'đôi',
  双: 'đôi',
  米: 'mét',
  公斤: 'kg',
  千克: 'kg',
};

/**
 * Ánh xạ đơn vị báo giá sang tiếng Việt chuẩn theo bảng cố định.
 * Giữ nguyên đơn vị nếu không thuộc bảng ánh xạ; trả về null nếu rỗng.
 */
export function normalizeUnitLabel(rawUnit: string | null | undefined): string | null {
  if (rawUnit === null || rawUnit === undefined) return null;
  const trimmed = rawUnit.normalize('NFKC').trim();
  if (!trimmed) return null;
  return FIXED_UNIT_ALIAS_MAP[trimmed] ?? trimmed;
}

/**
 * So sánh 2 đơn vị sau khi đã chuẩn hóa (ví dụ '个' và 'cái' -> cùng là 'cái').
 */
export function areUnitsEquivalentAfterNormalization(
  unitA: string | null | undefined,
  unitB: string | null | undefined
): boolean {
  const normA = normalizeUnitLabel(unitA)?.toLowerCase() ?? '';
  const normB = normalizeUnitLabel(unitB)?.toLowerCase() ?? '';
  return normA !== '' && normB !== '' && normA === normB;
}

/**
 * Chọn tên mặt hàng tiếng Việt cho ô "Mặt hàng báo giá":
 * - Khi ngôn ngữ nguồn không phải 'vi' và có product_name_vi -> ưu tiên product_name_vi.
 * - Khi thiếu product_name_vi -> giữ nguyên quoted_item_name gốc.
 */
export function resolveLocalizedItemName(input: {
  quoted_item_name?: string | null;
  product_name_vi?: string | null;
  source_language?: string | null;
}): string | null {
  const lang = (input.source_language ?? '').trim().toLowerCase();
  const viName = (input.product_name_vi ?? '').trim();
  if (lang !== 'vi' && viName) {
    return viName;
  }
  const rawName = (input.quoted_item_name ?? '').trim();
  return rawName || null;
}
