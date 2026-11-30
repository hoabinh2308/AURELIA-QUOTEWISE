-- Phase 1B.5: Sổ cam kết 5 nhóm (commitments)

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
