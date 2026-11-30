-- Phase 1B.4: Bảng chứng từ gắn đợt nhập / báo giá / mã hàng (documents)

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
