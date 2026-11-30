/** Hiển thị thanh/thẻ chuyển đổi chế độ giao diện (Cơ bản / Đầy đủ / Chuyên sâu) trên Topbar, Sidebar và Cài đặt. */
export const SHOW_UI_MODE_SWITCHER = false;

/** Hiển thị các banner gợi ý nâng cấp chế độ giao diện ở trang /cong-viec. */
export const SHOW_UPGRADE_BANNERS = false;

/** Hiển thị các công cụ Chuyên sâu (Gom nhiều xưởng, nhập Excel/CSV tiêu đề, sub-tab Chuyên sâu, Sổ dòng tiền theo lô). */
export const SHOW_ADVANCED_TOOLS = false;

/** Hiển thị bộ trọng số 3 chế độ, thanh trượt và xếp hạng tham khảo (/100) ở trang chi tiết đợt nhập. */
export const SHOW_RANKING = false;

/** Hiển thị biểu đồ Donut phân bổ trạng thái đợt trên Dashboard. */
export const SHOW_STATUS_DONUT = false;

export { getEffectiveUiMode } from '@/lib/ui-mode-hints';
