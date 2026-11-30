# QuoteWise Golden Evaluation Harness (`evals/`)

Thư mục này dành riêng cho việc đánh giá chất lượng đọc chứng từ thực tế của mô hình AI bằng bộ ảnh/văn bản **đã che thông tin cá nhân** do nhóm sản phẩm cung cấp (Mục 6.6).

- **Không** chạy trong CI mặc định (`npm test`) để tránh phụ thuộc mạng/tốn chi phí AI khi build.
- **Không** được đóng gói vào bản build Next.js hay chứa ảnh gốc chưa che trong git.

## Cấu trúc tệp JSON đầu vào do bạn tự chuẩn bị cục bộ

```json
[
  {
    "id": "case-01",
    "docType": "supplier_quote",
    "rawText": "nội dung tin nhắn đã che PII (nếu có)",
    "imagePath": "./duong-dan-anh-da-che.png",
    "expected": {
      "unit_price": 60000,
      "moq": 100,
      "currency": "VND"
    }
  }
]
```

## Cách chạy cục bộ

Thiết lập đầy đủ biến môi trường (`AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL` nếu dùng OpenAI-compatible) rồi chạy:

```bash
node evals/run-golden-eval.mjs --dataset path/to/your-redacted-golden.json
```

Script báo cáo:
1. Tỷ lệ khớp chính xác từng trường (`unit_price`, `moq`, `shipping_fee`, `deposit_percent`, `currency`).
2. Số lỗi **"sai mà tự tin"** (`certainty = 'direct'` nhưng sai khác đáp án gán nhãn tay) — mục tiêu trước phát hành là `0`.
3. Độ trễ trung bình và ước lượng token mỗi báo giá.
