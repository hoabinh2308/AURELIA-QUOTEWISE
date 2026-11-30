# DESIGN BRIEF — QuoteWise

> Triết lý cốt lõi: **"Mềm, xanh, gần gũi, như một người bạn giỏi tính toán"** dành cho chủ shop online Việt Nam.
> Thứ tự ưu tiên khi xung đột: **Hướng thiết kế QuoteWise > taste-skill > impeccable > design-dna**.

---

## 1. Nguyên tắc áp dụng từ 5 Skill

### 1.1 `taste-skill-main` (Anti-slop & Page Architecture)
- **Định danh rõ loại hình (`software` FinTech SaaS):** Mọi màn hình thể hiện đúng sản phẩm thật (hóa đơn tính giá vốn thật, bảng so sánh xưởng, tin nhắn Zalo), không dùng ảnh stock trang trí sáo rỗng, không số liệu/khách hàng giả.
- **Nhịp trang "một khung một ý" & lề đều:** Trang chủ chia phần rõ ràng, khoảng cách desktop `96px–120px`, lề trái/phải đồng nhất.
- **Lưới lệch & Bento bất đối xứng:** Tránh 3 thẻ giống hệt nhau; dùng lưới Bento 6 ô với ô `so-sanh` rộng gấp đôi, cột lệch 44%/56% hoặc 5/7.
- **Không câu sáo rỗng, không chú thích dưới ảnh:** Ảnh trong thẻ đi kèm tiêu đề/mô tả tính năng, không lặp lại caption dư thừa dưới khung ảnh; loại bỏ hoàn toàn các cụm từ AI sáo rỗng.
- **Vi tương tác tiết chế:** Nút chính nhấc `2px`, thẻ tính năng nhấc `4px` kèm bóng xanh sâu hơn, không lạm dụng carousel hay tab tự chuyển.

### 1.2 `impeccable-main` (Craft Floor & Operate/Persuade Discipline)
- **Phân tách Persuade vs Operate:**
  - *Persuade (`/` Trang chủ, `/login`, `/register`):* Tiêu đề mạnh (`clamp`), tương phản cỡ chữ rõ rệt, dẫn dắt bằng ảnh thật & 3D mềm.
  - *Operate (`/dashboard`, `/batches/[id]`, `/settings`, `QuoteExtractionDrawer`):* Công cụ lùi lại nhường chỗ cho số liệu; sidebar nền sáng, header chỉ 1 CTA, ưu tiên khả năng quét nhanh (`tabular-nums`), giảm chuyển động trang trí.
- **Sàn chất lượng (Craft Floor):**
  - Tương phản chữ tối thiểu `>= 4.5:1` (mực `#0B1321`, chữ phụ `#475569` / `#64748B`, không dùng xám nhạt).
  - Không dùng `border-left`/`border-right` trang trí > 1px, không gradient tím/chàm, không glassmorphism/blur mờ, không blob nền, không emoji, không vòng tròn icon làm minh họa.
  - Trạng thái luôn đi kèm **biểu tượng + chữ rõ nghĩa** (hổ phách `#FFF4DB`/`#8A5A00` = chưa xác nhận, đỏ `#FDECEE`/`#A4202E` = rủi ro/vượt hạn mức, xanh lá `#E6F6EC`/`#15803D` = đủ dữ liệu).
  - Bề mặt trình duyệt (selection, scrollbar, focus-visible ring, tabular-nums) đồng bộ từ hệ màu `brand-600`.
  - Hỗ trợ đầy đủ tiếng Việt có dấu (`line-height: 1.15` cho tiêu đề lớn để không cắt dấu).

### 1.3 `design-dna-main` (Hệ Design Tokens 3 chiều)
- **Design System:** Bộ token chuẩn hóa trong `tailwind.config.ts` & `:root` (`brand-50` đến `brand-600`, ink `#0B1321`, canvas `#F5F8FE`, card `#FFFFFF`, đường kẻ `#DCE6F5`).
- **Design Style:** Hình khối thống nhất (`12px` cho input/nút, `20px` cho thẻ, `28px` cho khung ảnh/hero) + bóng mềm sắc xanh (`0 1px 2px rgba(11,19,33,.04), 0 12px 32px -16px rgba(11,71,207,.28)`).
- **Typography:** Duy nhất **Plus Jakarta Sans** (`400, 500, 600, 700, 800`, subset `latin`, `latin-ext`, `vietnamese`), kết hợp `tabular-nums` trên toàn bộ tiền tệ/tỷ lệ.

### 1.4 `motion-design-skill-main` & `gsap-skills-main` (Kế hoạch Chuyển động)
- **Nguyên tắc chung:** Chỉ animate các thuộc tính GPU (`transform`, `opacity`), dùng `useGSAP()` kèm `scope` để tự động dọn dẹp khi unmount, tôn trọng `prefers-reduced-motion` (hiện ngay tức thì, không trượt/trôi). **Cấm** chạy hiệu ứng đếm số tiền, **cấm** lặp lại animation khi kéo thanh trượt trọng số.
- **Kế hoạch theo từng bề mặt:**
  1. **Trang chủ công khai (`/`):**
     - *Hero:* Tiêu đề hiện từng dòng (`y: 24 -> 0`, `opacity: 0 -> 1`, `600ms`, so le `80ms`, `power3.out`).
     - *Các phần cuộn xuống:* Hiện một lần bằng `ScrollTrigger` (`once: true`, `power3.out`).
     - *Lưới Bento 6 ô:* Hiện so le `80ms` một lần khi cuộn tới.
  2. **Đăng nhập / Đăng ký (`/login`, `/register`):**
     - Ảnh `hero-bao-gia.webp` ở cột trái trôi dọc nhẹ `6px` theo chu kỳ `5s` (`sine.inOut`, `yoyo`, lặp vô hạn nhẹ).
  3. **Không gian làm việc (`/dashboard`, `/batches/[id]`, `QuoteExtractionDrawer`):**
     - Tối thiểu và dứt khoát: vào trang mờ dần + trượt lên `8px` trong `250ms` (chỉ chạy đúng 1 lần khi tải, không kích hoạt lại khi kéo slider); ngăn kéo trượt vào `250ms`.
