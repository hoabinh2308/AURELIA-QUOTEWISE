-- Migration: 20261125000800_phase1a_doctype_provenance_and_corrections.sql
-- doc_type, source_ref, field_provenance, seller_type, payee_name và bảng field_corrections ẩn danh (1A.5)

ALTER TABLE public.supplier_quotes
  ADD COLUMN IF NOT EXISTS doc_type TEXT NOT NULL DEFAULT 'supplier_quote'
    CHECK (doc_type IN ('supplier_quote', 'freight_rate', 'invoice', 'contract', 'order_screenshot', 'settlement', 'other')),
  ADD COLUMN IF NOT EXISTS seller_type TEXT NULL
    CHECK (seller_type IN ('self_declared', 'verified', 'unknown')),
  ADD COLUMN IF NOT EXISTS payee_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS source_ref JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS field_provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS prompt_version TEXT NULL;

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
