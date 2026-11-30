-- Phase 2.1: Các bảng sau khi chốt (payments, shipments, shipment_events, receipts, receipt_adjustments, incidents)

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
