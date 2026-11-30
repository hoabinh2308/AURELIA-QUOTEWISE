-- Migration: 20261125000600_phase1a_sourcing_profiles_and_fx.sql
-- Bảng user_profiles (onboarding 5 câu & chế độ giao diện) và các cột nguồn hàng, ngoại tệ, hệ đo (1A.3)

CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  selling_experience TEXT NULL,
  experience_level TEXT NULL,
  sourcing_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  capital_range TEXT NULL,
  primary_goal TEXT NULL,
  ui_mode TEXT NOT NULL DEFAULT 'basic'
    CHECK (ui_mode IN ('basic', 'full')),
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

ALTER TABLE public.procurement_batches
  ADD COLUMN IF NOT EXISTS sourcing_scope TEXT NOT NULL DEFAULT 'domestic'
    CHECK (sourcing_scope IN ('domestic', 'foreign')),
  ADD COLUMN IF NOT EXISTS origin_country_code TEXT NOT NULL DEFAULT 'VN',
  ADD COLUMN IF NOT EXISTS default_currency TEXT NOT NULL DEFAULT 'VND',
  ADD COLUMN IF NOT EXISTS default_weight_unit TEXT NOT NULL DEFAULT 'kg'
    CHECK (default_weight_unit IN ('kg', 'g', 'lb', 'oz')),
  ADD COLUMN IF NOT EXISTS default_length_unit TEXT NOT NULL DEFAULT 'cm'
    CHECK (default_length_unit IN ('cm', 'inch', 'm')),
  ADD COLUMN IF NOT EXISTS destination_country TEXT NOT NULL DEFAULT 'VN',
  ADD COLUMN IF NOT EXISTS selling_currency TEXT NOT NULL DEFAULT 'VND',
  ADD COLUMN IF NOT EXISTS available_capital NUMERIC(15, 2) NULL CHECK (available_capital >= 0);

ALTER TABLE public.supplier_quotes
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'VND',
  ADD COLUMN IF NOT EXISTS fx_rate NUMERIC(15, 6) NULL CHECK (fx_rate > 0),
  ADD COLUMN IF NOT EXISTS fx_rate_date DATE NULL,
  ADD COLUMN IF NOT EXISTS fx_rate_source TEXT NULL,
  ADD COLUMN IF NOT EXISTS price_basis TEXT NOT NULL DEFAULT 'unknown'
    CHECK (price_basis IN ('ex_factory', 'foreign_warehouse', 'delivered_shop', 'unknown')),
  ADD COLUMN IF NOT EXISTS pricing_unit TEXT NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor NUMERIC(12, 4) NULL CHECK (conversion_factor > 0);
