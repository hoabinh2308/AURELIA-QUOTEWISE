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
