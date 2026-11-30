-- Phase 1B.6: Bảng phiên bản đóng băng bất biến khi chốt xưởng (plan_versions)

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
