-- Migration: 20261125000100_sync_schema_with_canonical.sql
-- Đồng bộ hoàn toàn migration với supabase/schema.sql (tương thích ngược với bản ghi hiện có)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Đồng bộ bảng procurement_batches
ALTER TABLE public.procurement_batches
  ADD COLUMN IF NOT EXISTS procurement_mode TEXT NOT NULL DEFAULT 'starter_test'
    CHECK (procurement_mode IN ('starter_test', 'regular_restock', 'campaign_urgent')),
  ADD COLUMN IF NOT EXISTS selection_note TEXT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'procurement_batches'
      AND column_name = 'notes'
  ) THEN
    EXECUTE 'UPDATE public.procurement_batches SET selection_note = COALESCE(selection_note, notes) WHERE notes IS NOT NULL';
  END IF;
END $$;

ALTER TABLE public.procurement_batches
  DROP COLUMN IF EXISTS notes,
  ALTER COLUMN platform_fee_percent DROP NOT NULL,
  ALTER COLUMN platform_fee_percent DROP DEFAULT,
  ALTER COLUMN weight_cost SET DEFAULT 35,
  ALTER COLUMN weight_deposit SET DEFAULT 50,
  ALTER COLUMN weight_speed SET DEFAULT 15;

-- 2. Đồng bộ bảng supplier_quotes
ALTER TABLE public.supplier_quotes
  ADD COLUMN IF NOT EXISTS source_file_mime TEXT NULL,
  ADD COLUMN IF NOT EXISTS pii_masked_before_ai BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS price_tiers JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS ai_ambiguities JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS commercial_risk_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS user_notes TEXT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'supplier_quotes'
      AND column_name = 'ai_extraction_notes'
  ) THEN
    EXECUTE $sql$
      UPDATE public.supplier_quotes
      SET ai_ambiguities = ai_extraction_notes
      WHERE jsonb_typeof(ai_extraction_notes) = 'array'
        AND jsonb_array_length(ai_extraction_notes) > 0
        AND jsonb_array_length(ai_ambiguities) = 0
    $sql$;
  END IF;
END $$;

ALTER TABLE public.supplier_quotes
  DROP COLUMN IF EXISTS ai_extraction_notes,
  ALTER COLUMN vat_percent DROP DEFAULT;

-- 3. Đồng bộ Indexes
DROP INDEX IF EXISTS public.idx_procurement_batches_user_id;
DROP INDEX IF EXISTS public.idx_supplier_quotes_user_id;
DROP INDEX IF EXISTS public.idx_supplier_quotes_batch_id;

CREATE INDEX IF NOT EXISTS idx_batches_user_id ON public.procurement_batches(user_id);
CREATE INDEX IF NOT EXISTS idx_quotes_user_id ON public.supplier_quotes(user_id);
CREATE INDEX IF NOT EXISTS idx_quotes_batch_id ON public.supplier_quotes(batch_id);

-- 4. Đồng bộ Trigger cập nhật updated_at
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

-- 5. Đồng bộ Chính sách RLS
ALTER TABLE public.procurement_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS procurement_batches_owner_policy ON public.procurement_batches;
DROP POLICY IF EXISTS "Users manage own batches" ON public.procurement_batches;
CREATE POLICY "Users manage own batches"
  ON public.procurement_batches
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS supplier_quotes_owner_policy ON public.supplier_quotes;
DROP POLICY IF EXISTS "Users manage own quotes" ON public.supplier_quotes;
CREATE POLICY "Users manage own quotes"
  ON public.supplier_quotes
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 6. Đồng bộ Storage Bucket 'quote-sources' và Policies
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
