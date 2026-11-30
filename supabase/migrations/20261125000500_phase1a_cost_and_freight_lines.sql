-- Migration: 20261125000500_phase1a_cost_and_freight_lines.sql
-- Bảng quote_cost_lines (dòng chi phí) và freight_rate_lines (biểu cước có bậc) cho Giai đoạn 1A.2

ALTER TABLE public.procurement_batches
  ADD COLUMN IF NOT EXISTS destination_warehouse TEXT NULL,
  ADD COLUMN IF NOT EXISTS actual_weight_kg NUMERIC(12, 4) NULL CHECK (actual_weight_kg >= 0),
  ADD COLUMN IF NOT EXISTS package_length_cm NUMERIC(12, 4) NULL CHECK (package_length_cm >= 0),
  ADD COLUMN IF NOT EXISTS package_width_cm NUMERIC(12, 4) NULL CHECK (package_width_cm >= 0),
  ADD COLUMN IF NOT EXISTS package_height_cm NUMERIC(12, 4) NULL CHECK (package_height_cm >= 0);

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
