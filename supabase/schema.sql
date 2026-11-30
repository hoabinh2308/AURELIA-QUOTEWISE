-- Bật extension tạo UUID
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. BẢNG ĐỢT NHẬP HÀNG (procurement_batches)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.procurement_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Thông tin định danh đợt nhập
  title TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit_label TEXT NOT NULL DEFAULT 'cái',

  -- Chế độ mục tiêu nhập hàng:
  -- 'starter_test': Khởi nghiệp / Test mẫu mới (ưu tiên nhẹ vốn cọc & MOQ thấp)
  -- 'regular_restock': Nhập bổ sung kho định kỳ (ưu tiên tối ưu giá vốn & biên lợi nhuận)
  -- 'campaign_urgent': Chiến dịch Sale / Mùa vụ / Livestream (ưu tiên tiến độ giao hàng đúng hạn)
  procurement_mode TEXT NOT NULL DEFAULT 'starter_test'
    CHECK (procurement_mode IN ('starter_test', 'regular_restock', 'campaign_urgent')),

  -- Số lượng & Tồn kho (required = max(0, target - usable))
  target_quantity INTEGER NOT NULL DEFAULT 0 CHECK (target_quantity >= 0),
  usable_inventory INTEGER NOT NULL DEFAULT 0 CHECK (usable_inventory >= 0),

  -- Thông số Kinh tế học Đơn hàng & Ràng buộc Nguồn lực của Shop (để NULL khi chưa nhập, không mặc định 0)
  expected_selling_price NUMERIC(15, 2) NULL CHECK (expected_selling_price >= 0),
  platform_fee_percent NUMERIC(5, 2) NULL CHECK (platform_fee_percent >= 0 AND platform_fee_percent <= 100),
  max_deposit_budget NUMERIC(15, 2) NULL CHECK (max_deposit_budget >= 0),
  required_delivery_date DATE NULL,
  destination_warehouse TEXT NULL,
  actual_weight_kg NUMERIC(12, 4) NULL CHECK (actual_weight_kg >= 0),
  package_length_cm NUMERIC(12, 4) NULL CHECK (package_length_cm >= 0),
  package_width_cm NUMERIC(12, 4) NULL CHECK (package_width_cm >= 0),
  package_height_cm NUMERIC(12, 4) NULL CHECK (package_height_cm >= 0),
  sourcing_scope TEXT NOT NULL DEFAULT 'domestic'
    CHECK (sourcing_scope IN ('domestic', 'foreign')),
  origin_country_code TEXT NOT NULL DEFAULT 'VN',
  default_currency TEXT NOT NULL DEFAULT 'VND',
  default_weight_unit TEXT NOT NULL DEFAULT 'kg'
    CHECK (default_weight_unit IN ('kg', 'g', 'lb', 'oz')),
  default_length_unit TEXT NOT NULL DEFAULT 'cm'
    CHECK (default_length_unit IN ('cm', 'inch', 'm')),
  destination_country TEXT NOT NULL DEFAULT 'VN',
  selling_currency TEXT NOT NULL DEFAULT 'VND',
  available_capital NUMERIC(15, 2) NULL CHECK (available_capital >= 0),
  target_profit_per_unit NUMERIC(15, 2) NULL,
  contingency_percent NUMERIC(5, 2) NULL CHECK (contingency_percent >= 0 AND contingency_percent <= 100),
  selling_fee_lines JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Trọng số ưu tiên đa tiêu chí (lưu trực tiếp xuống DB)
  weight_cost INTEGER NOT NULL DEFAULT 35 CHECK (weight_cost >= 0 AND weight_cost <= 100),
  weight_deposit INTEGER NOT NULL DEFAULT 50 CHECK (weight_deposit >= 0 AND weight_deposit <= 100),
  weight_speed INTEGER NOT NULL DEFAULT 15 CHECK (weight_speed >= 0 AND weight_speed <= 100),

  -- Quyết định của chủ shop
  selected_quote_id UUID NULL,
  selection_note TEXT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'negotiating', 'selected', 'archived')),

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. BẢNG BÁO GIÁ NHÀ CUNG CẤP (supplier_quotes)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.supplier_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Nếu batch_id IS NULL -> Báo giá nằm trong "Hộp chờ báo giá chưa gắn đợt"
  batch_id UUID NULL REFERENCES public.procurement_batches(id) ON DELETE SET NULL,

  -- Thông tin nguồn & Nhà cung cấp
  doc_type TEXT NOT NULL DEFAULT 'supplier_quote'
    CHECK (doc_type IN ('supplier_quote', 'freight_rate', 'invoice', 'contract', 'order_screenshot', 'settlement', 'other')),
  supplier_name TEXT NOT NULL,
  supplier_contact TEXT NULL,
  seller_type TEXT NULL
    CHECK (seller_type IN ('self_declared', 'verified', 'unknown')),
  payee_name TEXT NULL,
  inspection_plan TEXT NULL,
  source_type TEXT NOT NULL DEFAULT 'text' CHECK (source_type IN ('text', 'file', 'manual')),
  raw_source_text TEXT NULL,
  source_language TEXT NULL,
  translated_text TEXT NULL,
  source_file_path TEXT NULL,
  source_file_mime TEXT NULL,
  pii_masked_before_ai BOOLEAN NOT NULL DEFAULT true,
  source_ref JSONB NOT NULL DEFAULT '{}'::jsonb,
  field_provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  prompt_version TEXT NULL,

  -- Mặt hàng, Tiền tệ, Tỷ giá & Đơn giá
  quoted_item_name TEXT NULL,
  quoted_unit TEXT NULL,
  pricing_unit TEXT NULL,
  conversion_factor NUMERIC(12, 4) NULL CHECK (conversion_factor > 0),
  currency TEXT NOT NULL DEFAULT 'VND',
  fx_rate NUMERIC(15, 6) NULL CHECK (fx_rate > 0),
  fx_rate_date DATE NULL,
  fx_rate_source TEXT NULL,
  price_basis TEXT NOT NULL DEFAULT 'unknown'
    CHECK (price_basis IN ('ex_factory', 'foreign_warehouse', 'delivered_shop', 'unknown')),
  unit_price NUMERIC(15, 2) NULL CHECK (unit_price >= 0),
  moq INTEGER NULL CHECK (moq >= 1),

  -- Bảng giá theo bậc số lượng (nếu xưởng báo giá theo nấc: [{min_qty, unit_price}])
  price_tiers JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Phí giao hàng & Trạng thái xác nhận
  shipping_fee NUMERIC(15, 2) NULL CHECK (shipping_fee >= 0),
  shipping_status TEXT NOT NULL DEFAULT 'unconfirmed'
    CHECK (shipping_status IN ('confirmed', 'unconfirmed', 'included')),

  -- Thuế VAT & Trạng thái xác nhận (không mặc định 0 khi chưa xác nhận)
  vat_percent NUMERIC(5, 2) NULL CHECK (vat_percent >= 0 AND vat_percent <= 100),
  vat_status TEXT NOT NULL DEFAULT 'unconfirmed'
    CHECK (vat_status IN ('confirmed', 'unconfirmed', 'included')),

  -- Điều khoản đặt cọc, Biến thể cọc & Cơ sở tính cọc
  deposit_percent NUMERIC(5, 2) NULL CHECK (deposit_percent >= 0 AND deposit_percent <= 100),
  deposit_base TEXT NOT NULL DEFAULT 'unconfirmed'
    CHECK (deposit_base IN ('goods_only', 'total_order', 'unconfirmed')),
  deposit_variants JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Thời gian giao hàng & Hiệu lực báo giá
  estimated_delivery_date DATE NULL,
  lead_time_days INTEGER NULL CHECK (lead_time_days >= 0),
  delivery_status TEXT NOT NULL DEFAULT 'unconfirmed'
    CHECK (delivery_status IN ('confirmed', 'unconfirmed')),
  quote_valid_until DATE NULL,

  -- Cảnh báo của AI (Khoản thiếu, câu chữ mơ hồ, rủi ro điều khoản thương mại)
  ai_ambiguities JSONB NOT NULL DEFAULT '[]'::jsonb,
  commercial_risk_flags JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Trạng thái con người đã rà soát và phương án thử điều khoản (What-if)
  is_reviewed_by_user BOOLEAN NOT NULL DEFAULT false,
  what_if_overrides JSONB NULL,
  user_notes TEXT NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. CHỈ MỤC (INDEXES) & TRIGGER CẬP NHẬT THỜI GIAN
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_batches_user_id ON public.procurement_batches(user_id);
CREATE INDEX IF NOT EXISTS idx_quotes_user_id ON public.supplier_quotes(user_id);
CREATE INDEX IF NOT EXISTS idx_quotes_batch_id ON public.supplier_quotes(batch_id);

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_batches_updated_at ON public.procurement_batches;
CREATE TRIGGER trg_batches_updated_at
  BEFORE UPDATE ON public.procurement_batches
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_quotes_updated_at ON public.supplier_quotes;
CREATE TRIGGER trg_quotes_updated_at
  BEFORE UPDATE ON public.supplier_quotes
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 4. CHÍNH SÁCH BẢO MẬT ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.procurement_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own batches" ON public.procurement_batches;
CREATE POLICY "Users manage own batches"
  ON public.procurement_batches
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own quotes" ON public.supplier_quotes;
CREATE POLICY "Users manage own quotes"
  ON public.supplier_quotes
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Tạo Storage Bucket 'quote-sources' cho tệp/ảnh báo giá (nếu chưa có)
INSERT INTO storage.buckets (id, name, public)
VALUES ('quote-sources', 'quote-sources', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users upload own quote files" ON storage.objects;
CREATE POLICY "Users upload own quote files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'quote-sources' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users view own quote files" ON storage.objects;
CREATE POLICY "Users view own quote files"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'quote-sources' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users delete own quote files" ON storage.objects;
CREATE POLICY "Users delete own quote files"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'quote-sources' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ============================================================================
-- 5. NHẬT KÝ GỌI AI (ai_runs - không lưu nội dung chứng từ) & SỰ KIỆN ẨN DANH (usage_events)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ai_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_type TEXT NOT NULL,
  doc_type TEXT NULL,
  prompt_version TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL CHECK (output_tokens >= 0),
  total_tokens INTEGER NOT NULL CHECK (total_tokens >= 0),
  cost_usd NUMERIC(12, 8) NOT NULL CHECK (cost_usd >= 0),
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  file_hash TEXT NULL,
  validation_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'blocked_quota', 'blocked_config', 'validation_failed')),
  error_code TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.usage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name TEXT NOT NULL,
  duration_ms INTEGER NULL CHECK (duration_ms >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_runs_user_created_at ON public.ai_runs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_runs_created_at ON public.ai_runs(created_at);
CREATE INDEX IF NOT EXISTS idx_usage_events_created_at ON public.usage_events(created_at);

ALTER TABLE public.ai_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users insert own ai_runs" ON public.ai_runs;
CREATE POLICY "Users insert own ai_runs"
  ON public.ai_runs
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users view own ai_runs" ON public.ai_runs;
CREATE POLICY "Users view own ai_runs"
  ON public.ai_runs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Authenticated insert anonymous usage_events" ON public.usage_events;
CREATE POLICY "Authenticated insert anonymous usage_events"
  ON public.usage_events
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- ============================================================================
-- 6. HẠN MỨC CHI PHÍ HỆ THỐNG & GIỚI HẠN TẦN SUẤT ĐĂNG KÝ (auth_rate_limits)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_key TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_lookup ON public.auth_rate_limits(action_key, ip_hash, created_at);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.get_ai_system_spend_today(p_since TIMESTAMPTZ)
RETURNS NUMERIC AS $$
  SELECT COALESCE(SUM(cost_usd), 0)
  FROM public.ai_runs
  WHERE created_at >= p_since;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_ai_system_spend_today(TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ai_system_spend_today(TIMESTAMPTZ) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_and_record_register_attempt(
  p_ip_hash TEXT,
  p_max_attempts INTEGER,
  p_window_seconds INTEGER
)
RETURNS BOOLEAN AS $$
DECLARE
  recent_count INTEGER;
BEGIN
  DELETE FROM public.auth_rate_limits
  WHERE created_at < now() - make_interval(secs => GREATEST(p_window_seconds, 3600));

  SELECT COUNT(*) INTO recent_count
  FROM public.auth_rate_limits
  WHERE action_key = 'register'
    AND ip_hash = p_ip_hash
    AND created_at >= now() - make_interval(secs => p_window_seconds);

  IF recent_count >= p_max_attempts THEN
    RETURN false;
  END IF;

  INSERT INTO public.auth_rate_limits (action_key, ip_hash)
  VALUES ('register', p_ip_hash);

  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.check_and_record_register_attempt(TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_and_record_register_attempt(TEXT, INTEGER, INTEGER) TO anon, authenticated;

-- ============================================================================
-- 7. CHI PHÍ HAI LỚP: DÒNG CHI PHÍ (quote_cost_lines) & BIỂU CƯỚC BẬC (freight_rate_lines)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.quote_cost_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quote_id UUID NOT NULL REFERENCES public.supplier_quotes(id) ON DELETE CASCADE,
  cost_type TEXT NOT NULL
    CHECK (cost_type IN ('goods', 'domestic_shipping', 'international_freight', 'buying_agent_fee', 'inspection', 'packaging', 'tax', 'certification', 'other')),
  label TEXT NOT NULL,
  calc_method TEXT NOT NULL
    CHECK (calc_method IN ('fixed_total', 'per_unit', 'percent_of_goods', 'per_kg', 'per_cbm')),
  amount NUMERIC(15, 4) NULL CHECK (amount >= 0),
  rate_percent NUMERIC(7, 4) NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  currency TEXT NOT NULL DEFAULT 'VND',
  fx_rate NUMERIC(15, 6) NULL CHECK (fx_rate > 0),
  status TEXT NOT NULL DEFAULT 'unconfirmed'
    CHECK (status IN ('confirmed', 'estimated', 'unconfirmed', 'included_in_total')),
  payer TEXT NOT NULL DEFAULT 'buyer'
    CHECK (payer IN ('buyer', 'seller', 'shared', 'unknown')),
  collect_timing TEXT NOT NULL DEFAULT 'post_delivery'
    CHECK (collect_timing IN ('upfront', 'on_shipment', 'post_delivery', 'unknown')),
  is_recurring BOOLEAN NOT NULL DEFAULT false,
  is_from_price BOOLEAN NOT NULL DEFAULT false,
  source_ref TEXT NULL,
  certainty TEXT NOT NULL DEFAULT 'missing'
    CHECK (certainty IN ('direct', 'inferred', 'missing')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.freight_rate_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE CASCADE,
  carrier_name TEXT NOT NULL,
  route_origin TEXT NULL,
  destination TEXT NOT NULL,
  delivery_point TEXT NULL,
  tier_basis TEXT NOT NULL
    CHECK (tier_basis IN ('weight_kg', 'volume_cbm', 'goods_value')),
  min_value NUMERIC(15, 4) NOT NULL CHECK (min_value >= 0),
  max_value NUMERIC(15, 4) NULL CHECK (max_value >= 0),
  boundary_rule TEXT NOT NULL DEFAULT 'unspecified'
    CHECK (boundary_rule IN ('min_inclusive_max_exclusive', 'min_exclusive_max_inclusive', 'both_inclusive', 'unspecified')),
  charge_method TEXT NOT NULL
    CHECK (charge_method IN ('actual_weight', 'volumetric_weight', 'chargeable_max', 'per_cbm', 'weight_no_volumetric', 'unknown')),
  volumetric_divisor NUMERIC(12, 4) NULL CHECK (volumetric_divisor > 0),
  unit_rate NUMERIC(15, 4) NULL CHECK (unit_rate >= 0),
  currency TEXT NOT NULL DEFAULT 'VND',
  is_from_price BOOLEAN NOT NULL DEFAULT false,
  valid_until DATE NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'confirmed', 'unconfirmed')),
  source_ref TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cost_lines_quote_id ON public.quote_cost_lines(quote_id);
CREATE INDEX IF NOT EXISTS idx_cost_lines_user_id ON public.quote_cost_lines(user_id);
CREATE INDEX IF NOT EXISTS idx_freight_lines_batch_id ON public.freight_rate_lines(batch_id);
CREATE INDEX IF NOT EXISTS idx_freight_lines_quote_id ON public.freight_rate_lines(quote_id);
CREATE INDEX IF NOT EXISTS idx_freight_lines_user_id ON public.freight_rate_lines(user_id);

DROP TRIGGER IF EXISTS trg_cost_lines_updated_at ON public.quote_cost_lines;
CREATE TRIGGER trg_cost_lines_updated_at
  BEFORE UPDATE ON public.quote_cost_lines
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_freight_lines_updated_at ON public.freight_rate_lines;
CREATE TRIGGER trg_freight_lines_updated_at
  BEFORE UPDATE ON public.freight_rate_lines
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.quote_cost_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.freight_rate_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own cost lines" ON public.quote_cost_lines;
CREATE POLICY "Users manage own cost lines"
  ON public.quote_cost_lines
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own freight rate lines" ON public.freight_rate_lines;
CREATE POLICY "Users manage own freight rate lines"
  ON public.freight_rate_lines
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- 8. HỒ SƠ NGƯỜI DÙNG & CHẾ ĐỘ GIAO DIỆN (user_profiles)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  selling_experience TEXT NULL,
  experience_level TEXT NULL,
  sourcing_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  capital_range TEXT NULL,
  primary_goal TEXT NULL,
  ui_mode TEXT NOT NULL DEFAULT 'basic'
    CHECK (ui_mode IN ('basic', 'full', 'advanced')),
  onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  legacy_mode_notified BOOLEAN NOT NULL DEFAULT false,
  tour_progress JSONB NOT NULL DEFAULT '{}'::jsonb,
  dismissed_hints JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own profile" ON public.user_profiles;
CREATE POLICY "Users manage own profile"
  ON public.user_profiles
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- 9. BẢNG GHI NHẬN CHỖ SHOP SỬA SAU KHI AI ĐỌC (field_corrections — ẩn danh, đã che PII)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.field_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type TEXT NOT NULL,
  prompt_version TEXT NULL,
  field_name TEXT NOT NULL,
  ai_value TEXT NULL,
  ai_certainty TEXT NOT NULL
    CHECK (ai_certainty IN ('direct', 'inferred', 'missing')),
  user_value TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_field_corrections_doc_field
  ON public.field_corrections(doc_type, field_name);

ALTER TABLE public.field_corrections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users insert anonymous field corrections" ON public.field_corrections;
CREATE POLICY "Authenticated users insert anonymous field corrections"
  ON public.field_corrections
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- ============================================================================
-- 10. HỒ SƠ CHỨNG TỪ & KHÓA CHỐT KHI THIẾU GIẤY TỜ BẮT BUỘC (documents)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE SET NULL,
  doc_type TEXT NOT NULL DEFAULT 'other'
    CHECK (doc_type IN ('supplier_quote', 'freight_rate', 'invoice', 'contract', 'order_screenshot', 'settlement', 'other')),
  title TEXT NOT NULL,
  counterparty_name TEXT NULL,
  item_or_parcel_code TEXT NULL,
  doc_date DATE NULL,
  proven_clause TEXT NULL,
  file_path TEXT NULL,
  file_mime TEXT NULL,
  status TEXT NOT NULL DEFAULT 'not_received'
    CHECK (status IN ('not_received', 'received_pending_reconcile', 'reconciled', 'needs_more')),
  required_before_deposit BOOLEAN NOT NULL DEFAULT false,
  reviewed_by TEXT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  source_ref TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documents_batch_id ON public.documents(batch_id);
CREATE INDEX IF NOT EXISTS idx_documents_quote_id ON public.documents(quote_id);
CREATE INDEX IF NOT EXISTS idx_documents_user_id ON public.documents(user_id);

DROP TRIGGER IF EXISTS trg_documents_updated_at ON public.documents;
CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own documents" ON public.documents;
CREATE POLICY "Users manage own documents"
  ON public.documents
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- 11. SỔ CAM KẾT THƯƠNG MẠI & VẬN CHUYỂN (commitments)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.commitments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE SET NULL,
  document_id UUID NULL REFERENCES public.documents(id) ON DELETE SET NULL,
  category TEXT NOT NULL
    CHECK (category IN ('insurance', 'declared_value', 'max_compensation', 'return_policy', 'deposit_penalty')),
  title TEXT NOT NULL,
  commitment_text TEXT NOT NULL,
  numeric_limit NUMERIC(15, 4) NULL CHECK (numeric_limit >= 0),
  currency TEXT NULL,
  counterparty_name TEXT NULL,
  source_ref TEXT NULL,
  certainty TEXT NOT NULL DEFAULT 'inferred'
    CHECK (certainty IN ('direct', 'inferred', 'missing')),
  confirmed_by_user BOOLEAN NOT NULL DEFAULT false,
  confirmed_by TEXT NULL,
  confirmed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commitments_batch_id ON public.commitments(batch_id);
CREATE INDEX IF NOT EXISTS idx_commitments_user_id ON public.commitments(user_id);

DROP TRIGGER IF EXISTS trg_commitments_updated_at ON public.commitments;
CREATE TRIGGER trg_commitments_updated_at
  BEFORE UPDATE ON public.commitments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.commitments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own commitments" ON public.commitments;
CREATE POLICY "Users manage own commitments"
  ON public.commitments
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- 12. PHIÊN BẢN ĐÓNG BĂNG BẤT BIẾN KHI CHỐT ĐỢT (plan_versions)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.plan_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE SET NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  selection_note TEXT NULL,
  snapshot_quote JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_assumptions JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_evaluation JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_raw_message TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_versions_batch_ver
  ON public.plan_versions(batch_id, version_number);
CREATE INDEX IF NOT EXISTS idx_plan_versions_batch_id
  ON public.plan_versions(batch_id);
CREATE INDEX IF NOT EXISTS idx_plan_versions_user_id
  ON public.plan_versions(user_id);

CREATE OR REPLACE FUNCTION public.prevent_plan_version_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'plan_versions is immutable; create a new version instead';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_plan_versions_immutable ON public.plan_versions;
CREATE TRIGGER trg_plan_versions_immutable
  BEFORE UPDATE OR DELETE ON public.plan_versions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_plan_version_mutation();

ALTER TABLE public.plan_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own plan versions" ON public.plan_versions;
CREATE POLICY "Users view own plan versions"
  ON public.plan_versions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own plan versions" ON public.plan_versions;
CREATE POLICY "Users insert own plan versions"
  ON public.plan_versions
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- 13. GIAI ĐOẠN 2: SAU KHI CHỐT (payments, shipments, shipment_events, receipts, incidents)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE SET NULL,
  document_id UUID NULL REFERENCES public.documents(id) ON DELETE SET NULL,
  milestone_label TEXT NOT NULL,
  payee_name TEXT NULL,
  due_date DATE NULL,
  payable_amount NUMERIC(15, 2) NOT NULL CHECK (payable_amount >= 0),
  paid_amount NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  remaining_amount NUMERIC(15, 2) NULL CHECK (remaining_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'VND',
  tax_and_fee_scope TEXT NOT NULL DEFAULT 'unknown'
    CHECK (tax_and_fee_scope IN ('included', 'excluded', 'partial', 'unknown')),
  tax_and_fee_included_amount NUMERIC(15, 2) NULL CHECK (tax_and_fee_included_amount >= 0),
  paid_at TIMESTAMPTZ NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'partial', 'paid')),
  source_ref TEXT NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_batch_id ON public.payments(batch_id);
CREATE INDEX IF NOT EXISTS idx_payments_due_date ON public.payments(user_id, due_date);

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own payments" ON public.payments;
CREATE POLICY "Users manage own payments"
  ON public.payments
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE SET NULL,
  tracking_code TEXT NULL,
  carrier_name TEXT NULL,
  current_milestone TEXT NOT NULL DEFAULT 'awaiting_dispatch'
    CHECK (current_milestone IN ('awaiting_dispatch', 'in_transit', 'arrived_hub', 'carrier_delivered', 'warehouse_received', 'disputed')),
  reported_by TEXT NULL,
  handover_proof_ref TEXT NULL,
  carrier_marked_delivered BOOLEAN NOT NULL DEFAULT false,
  carrier_delivered_at TIMESTAMPTZ NULL,
  completed_at TIMESTAMPTZ NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipments_batch_id ON public.shipments(batch_id);
CREATE INDEX IF NOT EXISTS idx_shipments_tracking_code ON public.shipments(tracking_code);

DROP TRIGGER IF EXISTS trg_shipments_updated_at ON public.shipments;
CREATE TRIGGER trg_shipments_updated_at
  BEFORE UPDATE ON public.shipments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own shipments" ON public.shipments;
CREATE POLICY "Users manage own shipments"
  ON public.shipments
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.shipment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shipment_id UUID NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  event_dedup_key TEXT NOT NULL,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('dispatch', 'in_transit', 'arrived_hub', 'carrier_delivered', 'warehouse_confirmed', 'adjustment', 'other')),
  reported_by TEXT NULL,
  event_time TIMESTAMPTZ NULL,
  source_ref TEXT NULL,
  raw_notice TEXT NULL,
  confirmed_by_user BOOLEAN NOT NULL DEFAULT false,
  applied_to_inventory BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shipment_events_dedup
  ON public.shipment_events(shipment_id, event_dedup_key);
CREATE INDEX IF NOT EXISTS idx_shipment_events_batch_id
  ON public.shipment_events(batch_id);

ALTER TABLE public.shipment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own shipment_events" ON public.shipment_events;
CREATE POLICY "Users manage own shipment_events"
  ON public.shipment_events
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  shipment_id UUID NULL REFERENCES public.shipments(id) ON DELETE SET NULL,
  event_dedup_key TEXT NULL,
  expected_qty INTEGER NOT NULL CHECK (expected_qty >= 0),
  received_qty INTEGER NULL CHECK (received_qty >= 0),
  missing_qty INTEGER NOT NULL DEFAULT 0 CHECK (missing_qty >= 0),
  damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  usable_qty INTEGER NULL CHECK (usable_qty >= 0),
  confirmed_by_user BOOLEAN NOT NULL DEFAULT false,
  confirmed_by TEXT NULL,
  confirmed_at TIMESTAMPTZ NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_receipts_dedup
  ON public.receipts(batch_id, event_dedup_key);
CREATE INDEX IF NOT EXISTS idx_receipts_batch_id ON public.receipts(batch_id);

DROP TRIGGER IF EXISTS trg_receipts_updated_at ON public.receipts;
CREATE TRIGGER trg_receipts_updated_at
  BEFORE UPDATE ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own receipts" ON public.receipts;
CREATE POLICY "Users manage own receipts"
  ON public.receipts
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.receipt_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receipt_id UUID NOT NULL REFERENCES public.receipts(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  previous_usable_qty INTEGER NOT NULL CHECK (previous_usable_qty >= 0),
  new_usable_qty INTEGER NOT NULL CHECK (new_usable_qty >= 0),
  delta_qty INTEGER NOT NULL,
  reason TEXT NOT NULL,
  adjusted_by TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_receipt_adjustments_receipt_id
  ON public.receipt_adjustments(receipt_id);

ALTER TABLE public.receipt_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own receipt_adjustments" ON public.receipt_adjustments;
CREATE POLICY "Users manage own receipt_adjustments"
  ON public.receipt_adjustments
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  shipment_id UUID NULL REFERENCES public.shipments(id) ON DELETE SET NULL,
  receipt_id UUID NULL REFERENCES public.receipts(id) ON DELETE SET NULL,
  plan_version_id UUID NULL REFERENCES public.plan_versions(id) ON DELETE SET NULL,
  source_kind TEXT NOT NULL DEFAULT 'shipment'
    CHECK (source_kind IN ('shipment', 'return_order', 'warehouse_shortage')),
  title TEXT NOT NULL,
  missing_or_damaged_qty INTEGER NULL CHECK (missing_or_damaged_qty >= 0),
  actual_extra_cost NUMERIC(15, 2) NULL CHECK (actual_extra_cost >= 0),
  evidence_file_path TEXT NULL,
  evidence_video_url TEXT NULL,
  committed_terms_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  assignee_name TEXT NULL,
  carrier_offered_amount NUMERIC(15, 2) NULL CHECK (carrier_offered_amount >= 0),
  shop_accepted_amount NUMERIC(15, 2) NULL CHECK (shop_accepted_amount >= 0),
  received_compensation_amount NUMERIC(15, 2) NULL CHECK (received_compensation_amount >= 0),
  payout_proof_ref TEXT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'negotiating', 'resolved', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_incidents_batch_id ON public.incidents(batch_id);
CREATE INDEX IF NOT EXISTS idx_incidents_shipment_id ON public.incidents(shipment_id);

DROP TRIGGER IF EXISTS trg_incidents_updated_at ON public.incidents;
CREATE TRIGGER trg_incidents_updated_at
  BEFORE UPDATE ON public.incidents
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own incidents" ON public.incidents;
CREATE POLICY "Users manage own incidents"
  ON public.incidents
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Giai đoạn 2.5: Bảng quyết toán phía bán (sales_settlements) tách 3 trường hoa hồng và quảng cáo
CREATE TABLE IF NOT EXISTS public.sales_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  order_ref TEXT NOT NULL,
  platform_name TEXT NULL,
  sold_qty INTEGER NULL CHECK (sold_qty > 0),
  customer_paid_amount NUMERIC(15, 2) NULL CHECK (customer_paid_amount >= 0),
  platform_subsidy_amount NUMERIC(15, 2) NULL CHECK (platform_subsidy_amount >= 0),
  settlement_amount NUMERIC(15, 2) NULL CHECK (settlement_amount >= 0),
  commission_setting_percent NUMERIC(7, 4) NULL
    CHECK (commission_setting_percent >= 0 AND commission_setting_percent <= 100),
  commission_displayed_percent NUMERIC(7, 4) NULL
    CHECK (commission_displayed_percent >= 0 AND commission_displayed_percent <= 100),
  commission_actual_amount NUMERIC(15, 2) NULL CHECK (commission_actual_amount >= 0),
  ads_cost_amount NUMERIC(15, 2) NULL CHECK (ads_cost_amount >= 0),
  external_ads_cost_amount NUMERIC(15, 2) NULL CHECK (external_ads_cost_amount >= 0),
  refund_amount NUMERIC(15, 2) NULL CHECK (refund_amount >= 0),
  packaging_cost_amount NUMERIC(15, 2) NULL CHECK (packaging_cost_amount >= 0),
  other_selling_cost_amount NUMERIC(15, 2) NULL CHECK (other_selling_cost_amount >= 0),
  settlement_status TEXT NOT NULL DEFAULT 'pending_settlement'
    CHECK (settlement_status IN ('pending_settlement', 'settled', 'refunded')),
  settled_at TIMESTAMPTZ NULL,
  source_ref TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_settlements_batch_id
  ON public.sales_settlements(batch_id);
CREATE INDEX IF NOT EXISTS idx_sales_settlements_user_id
  ON public.sales_settlements(user_id);

DROP TRIGGER IF EXISTS trg_sales_settlements_updated_at ON public.sales_settlements;
CREATE TRIGGER trg_sales_settlements_updated_at
  BEFORE UPDATE ON public.sales_settlements
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.sales_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own sales_settlements" ON public.sales_settlements;
CREATE POLICY "Users manage own sales_settlements"
  ON public.sales_settlements
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Giai đoạn 2.9: Chuyến hàng gom nhiều xưởng và phân bổ cước chung (không đặt mặc định cách phân bổ)
CREATE TABLE IF NOT EXISTS public.consolidated_shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  carrier_name TEXT NULL,
  tracking_code TEXT NULL,
  total_shared_freight_amount NUMERIC(15, 2) NULL CHECK (total_shared_freight_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'VND',
  allocation_method TEXT NULL
    CHECK (allocation_method IN ('by_weight', 'by_value', 'by_package')),
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consolidated_shipments_user_id
  ON public.consolidated_shipments(user_id);

DROP TRIGGER IF EXISTS trg_consolidated_shipments_updated_at ON public.consolidated_shipments;
CREATE TRIGGER trg_consolidated_shipments_updated_at
  BEFORE UPDATE ON public.consolidated_shipments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.consolidated_shipments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own consolidated_shipments" ON public.consolidated_shipments;
CREATE POLICY "Users manage own consolidated_shipments"
  ON public.consolidated_shipments
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.consolidated_shipment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consolidated_shipment_id UUID NOT NULL REFERENCES public.consolidated_shipments(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE SET NULL,
  supplier_name TEXT NULL,
  weight_kg NUMERIC(12, 4) NULL CHECK (weight_kg >= 0),
  goods_value NUMERIC(15, 2) NULL CHECK (goods_value >= 0),
  package_count INTEGER NULL CHECK (package_count >= 0),
  allocated_freight_amount NUMERIC(15, 2) NULL CHECK (allocated_freight_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consolidated_shipment_items_shipment_id
  ON public.consolidated_shipment_items(consolidated_shipment_id);
CREATE INDEX IF NOT EXISTS idx_consolidated_shipment_items_batch_id
  ON public.consolidated_shipment_items(batch_id);

DROP TRIGGER IF EXISTS trg_consolidated_shipment_items_updated_at ON public.consolidated_shipment_items;
CREATE TRIGGER trg_consolidated_shipment_items_updated_at
  BEFORE UPDATE ON public.consolidated_shipment_items
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.consolidated_shipment_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own consolidated_shipment_items" ON public.consolidated_shipment_items;
CREATE POLICY "Users manage own consolidated_shipment_items"
  ON public.consolidated_shipment_items
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Giai đoạn 3.2: Bảng phương án nhập ghép nhiều báo giá / chia đợt và chặng thời gian sẵn sàng bán
CREATE TABLE IF NOT EXISTS public.import_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  option_kind TEXT NOT NULL DEFAULT 'multi_factory'
    CHECK (option_kind IN ('single', 'multi_factory', 'split_batch')),
  quote_allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
  lead_time_stages JSONB NOT NULL DEFAULT '[]'::jsonb,
  start_date DATE NULL,
  total_quantity INTEGER NULL CHECK (total_quantity >= 0),
  total_known_cost_vnd NUMERIC(15, 2) NULL CHECK (total_known_cost_vnd >= 0),
  total_cash_required_today_vnd NUMERIC(15, 2) NULL CHECK (total_cash_required_today_vnd >= 0),
  blended_unit_cost_vnd NUMERIC(15, 2) NULL CHECK (blended_unit_cost_vnd >= 0),
  ready_to_sell_min_days INTEGER NULL CHECK (ready_to_sell_min_days >= 0),
  ready_to_sell_max_days INTEGER NULL CHECK (ready_to_sell_max_days >= 0),
  ready_to_sell_earliest_date DATE NULL,
  ready_to_sell_latest_date DATE NULL,
  selection_notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_options_batch_id
  ON public.import_options(batch_id);
CREATE INDEX IF NOT EXISTS idx_import_options_user_id
  ON public.import_options(user_id);

DROP TRIGGER IF EXISTS trg_import_options_updated_at ON public.import_options;
CREATE TRIGGER trg_import_options_updated_at
  BEFORE UPDATE ON public.import_options
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.import_options ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own import_options" ON public.import_options;
CREATE POLICY "Users manage own import_options"
  ON public.import_options
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Giai đoạn 3.3: Sổ dòng tiền theo lô (batch_cash_entries)
CREATE TABLE IF NOT EXISTS public.batch_cash_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('outflow', 'inflow')),
  category TEXT NOT NULL DEFAULT 'other',
  amount NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
  source_kind TEXT NOT NULL DEFAULT 'manual'
    CHECK (source_kind IN ('payment', 'settlement', 'incident', 'manual')),
  source_ref TEXT NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_batch_cash_entries_batch_date
  ON public.batch_cash_entries(batch_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_batch_cash_entries_user_id
  ON public.batch_cash_entries(user_id);

DROP TRIGGER IF EXISTS trg_batch_cash_entries_updated_at ON public.batch_cash_entries;
CREATE TRIGGER trg_batch_cash_entries_updated_at
  BEFORE UPDATE ON public.batch_cash_entries
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.batch_cash_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own batch_cash_entries" ON public.batch_cash_entries;
CREATE POLICY "Users manage own batch_cash_entries"
  ON public.batch_cash_entries
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Giai đoạn 3.5: Bộ nhớ riêng theo tài khoản shop (AI 12)
CREATE TABLE IF NOT EXISTS public.shop_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  memory_kind TEXT NOT NULL
    CHECK (memory_kind IN ('freight_template', 'glossary_term', 'supplier_question_template', 'market_checklist_note')),
  supplier_name TEXT NULL,
  origin_country_code TEXT NULL,
  title TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  confirmed_by_user BOOLEAN NOT NULL DEFAULT true,
  source_ref TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_memories_user_id
  ON public.shop_memories(user_id);

DROP TRIGGER IF EXISTS trg_shop_memories_updated_at ON public.shop_memories;
CREATE TRIGGER trg_shop_memories_updated_at
  BEFORE UPDATE ON public.shop_memories
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.shop_memories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own shop_memories" ON public.shop_memories;
CREATE POLICY "Users manage own shop_memories"
  ON public.shop_memories
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
