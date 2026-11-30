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
