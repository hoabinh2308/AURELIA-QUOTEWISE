Đường link website: https://aiesandy2.vercel.app/
Hiện tại để thuận tiện cho việc test và trải nghiệm website, nhóm đã tạm tắt tính năng xác thực email và đăng nhập bằng google. 


# QuoteWise: hướng dẫn kết nối từ A đến Z

## 1. Supabase
1. Vào https://supabase.com, tạo Project mới, đợi vài phút cho khởi tạo xong.
2. Mở **SQL Editor** > New query, dán toàn bộ `supabase/schema.sql` > Run. File này tạo bảng, RLS và bucket `quote-sources`. Có lệnh DROP TABLE, chỉ chạy khi khởi tạo mới.
3. Kiểm tra: **Table Editor** thấy 2 bảng `procurement_batches`, `supplier_quotes`; **Storage** thấy bucket `quote-sources`.
4. **Project Settings > API**: copy `Project URL` và khóa `anon public`.
5. **Authentication > Providers > Email**: khi test, tắt "Confirm email" để đăng ký xong vào luôn.

## 2. Gemini
1. Vào https://aistudio.google.com/apikey, bấm Create API key.
2. Copy khóa. Tuyệt đối không đặt tiền tố `NEXT_PUBLIC_` cho khóa này.

## 3. Chạy máy local
```bash
cp .env.example .env.local   # điền 3 biến
npm install
npm run dev                  # http://localhost:3000
npm run lint && npm run build
```
`.env.local`:
```
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
AI_PROVIDER=gemini
AI_MODEL=gemini-2.5-flash
GEMINI_API_KEY=AIza...
AI_DAILY_USER_CALL_LIMIT=<số lượt AI tối đa mỗi tài khoản mỗi ngày>
AI_DAILY_SYSTEM_COST_CAP_USD=<trần chi phí USD toàn hệ thống mỗi ngày>
AI_PRICE_INPUT_PER_1M_USD=<đơn giá USD mỗi 1 triệu input token>
AI_PRICE_OUTPUT_PER_1M_USD=<đơn giá USD mỗi 1 triệu output token>
AUTH_REGISTER_HOURLY_LIMIT=<số lượt đăng ký tối đa mỗi giờ trên mỗi IP>
```

## 4. GitHub
```bash
git init && git add . && git commit -m "QuoteWise"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/quotewise.git
git push -u origin main
```
(`.env.local` đã nằm trong `.gitignore`, không bị đẩy lên.)

## 5. Vercel
1. https://vercel.com > Add New > Project > Import repo `quotewise`.
2. Mục **Environment Variables**, thêm đúng 3 biến ở bước 3.
3. Deploy. Lấy URL dạng `https://quotewise-xxx.vercel.app`.
4. Quay lại Supabase: **Authentication > URL Configuration**, đặt Site URL và Redirect URLs là URL Vercel (để email xác nhận quay về đúng trang).

## Kiểm tra sau khi kết nối
Đăng ký tài khoản > thấy màn hình trống > Tạo đợt nhập > Lưu báo giá (dán văn bản) > Phân tích bằng AI > xác nhận > mở đợt nhập xem bảng so sánh.

## Lỗi thường gặp
- "Invalid API key" khi đăng nhập: sai URL/anon key hoặc chưa restart `npm run dev` sau khi sửa `.env.local`.
- "new row violates row-level security": chưa chạy schema.sql, hoặc chưa đăng nhập.
- AI luôn báo quá tải: `GEMINI_API_KEY` thiếu/sai (xem trang Cấu hình & Tài khoản trong app) hoặc hết hạn mức miễn phí; vẫn nhập tay được.
- Tải ảnh lỗi: tệp trên 3 MB hoặc bucket `quote-sources` chưa tạo.
"# ARELLIA-AIE" 
