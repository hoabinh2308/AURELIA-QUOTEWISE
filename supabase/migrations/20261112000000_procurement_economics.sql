-- Migration: 20261112000000_procurement_economics.sql
-- Cấu trúc cơ sở dữ liệu chuẩn cho QuoteWise: Đợt nhập hàng (procurement_batches) & Báo giá nhà cung cấp (supplier_quotes)
-- Giữ tương thích ngược 100% với các bảng hiện có trong SCHEMA.sql

-- 1. Bảng Đợt nhập hàng (procurement_batches)
CREATE TABLE IF NOT EXISTS public.procurement_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit_label TEXT NOT NULL DEFAULT 'cái',
  target_quantity INTEGER NOT NULL DEFAULT 0 CHECK (target_quantity >= 0),
  usable_inventory INTEGER NOT NULL DEFAULT 0 CHECK (usable_inventory >= 0),
  -- Các trường Kinh tế học & Ràng buộc
  expected_selling_price NUMERIC(15, 2) NULL CHECK (expected_selling_price >= 0),
  platform_fee_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (platform_fee_percent >= 0 AND platform_fee_percent <= 100),
  max_deposit_budget NUMERIC(15, 2) NULL CHECK (max_deposit_budget >= 0),
  required_delivery_date DATE NULL,
  -- Trọng số ưu tiên của chủ shop (lưu vào DB)
  weight_cost INTEGER NOT NULL DEFAULT 45 CHECK (weight_cost >= 0 AND weight_cost <= 100),
  weight_deposit INTEGER NOT NULL DEFAULT 30 CHECK (weight_deposit >= 0 AND weight_deposit <= 100),
  weight_speed INTEGER NOT NULL DEFAULT 25 CHECK (weight_speed >= 0 AND weight_speed <= 100),
  selected_quote_id UUID NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'negotiating', 'selected', 'archived')),
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Bảng Báo giá nhà cung cấp (supplier_quotes)
CREATE TABLE IF NOT EXISTS public.supplier_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NULL REFERENCES public.procurement_batches(id) ON DELETE SET NULL, -- NULL = nằm trong Hộp chờ chưa gắn đợt
  supplier_name TEXT NOT NULL,
  supplier_contact TEXT NULL,
  source_type TEXT NOT NULL DEFAULT 'text' CHECK (source_type IN ('text', 'file', 'manual')),
  raw_source_text TEXT NULL,
  source_file_path TEXT NULL,

  -- Dữ liệu thương mại & Cờ xác nhận (NULL nghĩa là nguồn chưa cung cấp / chờ hỏi)
  quoted_item_name TEXT NULL,
  quoted_unit TEXT NULL,
  unit_price NUMERIC(15, 2) NULL CHECK (unit_price >= 0),
  moq INTEGER NULL CHECK (moq >= 1),

  shipping_fee NUMERIC(15, 2) NULL CHECK (shipping_fee >= 0),
  shipping_status TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (shipping_status IN ('confirmed', 'unconfirmed', 'included')),

  vat_percent NUMERIC(5, 2) NULL DEFAULT 0 CHECK (vat_percent >= 0 AND vat_percent <= 100),
  vat_status TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (vat_status IN ('confirmed', 'unconfirmed', 'included')),

  deposit_percent NUMERIC(5, 2) NULL CHECK (deposit_percent >= 0 AND deposit_percent <= 100),
  deposit_base TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (deposit_base IN ('goods_only', 'total_order', 'unconfirmed')),

  estimated_delivery_date DATE NULL,
  lead_time_days INTEGER NULL CHECK (lead_time_days >= 0),
  delivery_status TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (delivery_status IN ('confirmed', 'unconfirmed')),

  quote_valid_until DATE NULL,
  ai_extraction_notes JSONB NOT NULL DEFAULT '[]'::jsonb, -- Lưu các cảnh báo/trích dẫn câu gốc từ AI
  is_reviewed_by_user BOOLEAN NOT NULL DEFAULT false,

  -- Lưu phương án thử điều khoản (What-if Scenario) tách biệt với dữ liệu đã xác nhận
  what_if_overrides JSONB NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes tối ưu truy vấn theo người dùng và đợt nhập
CREATE INDEX IF NOT EXISTS idx_procurement_batches_user_id ON public.procurement_batches(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_supplier_quotes_user_id ON public.supplier_quotes(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_supplier_quotes_batch_id ON public.supplier_quotes(batch_id);

-- Bật RLS bảo mật tuyệt đối theo user_id
ALTER TABLE public.procurement_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS procurement_batches_owner_policy ON public.procurement_batches;
CREATE POLICY procurement_batches_owner_policy
  ON public.procurement_batches
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS supplier_quotes_owner_policy ON public.supplier_quotes;
CREATE POLICY supplier_quotes_owner_policy
  ON public.supplier_quotes
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
