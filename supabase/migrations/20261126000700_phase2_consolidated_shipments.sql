-- Giai đoạn 2.9: Chuyến hàng gom nhiều xưởng và phân bổ cước chung (không đặt mặc định cách phân bổ)

CREATE TABLE IF NOT EXISTS public.consolidated_shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  carrier_name TEXT NULL,
  tracking_code TEXT NULL,
  total_shared_freight_amount NUMERIC(15, 2) NULL CHECK (total_shared_freight_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'VND',
  allocation_method TEXT NULL
    CHECK (allocation_method IN ('by_weight', 'by_value', 'by_package')),
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consolidated_shipments_user_id
  ON public.consolidated_shipments(user_id);

DROP TRIGGER IF EXISTS trg_consolidated_shipments_updated_at ON public.consolidated_shipments;
CREATE TRIGGER trg_consolidated_shipments_updated_at
  BEFORE UPDATE ON public.consolidated_shipments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.consolidated_shipments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own consolidated_shipments" ON public.consolidated_shipments;
CREATE POLICY "Users manage own consolidated_shipments"
  ON public.consolidated_shipments
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.consolidated_shipment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consolidated_shipment_id UUID NOT NULL REFERENCES public.consolidated_shipments(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  quote_id UUID NULL REFERENCES public.supplier_quotes(id) ON DELETE SET NULL,
  supplier_name TEXT NULL,
  weight_kg NUMERIC(12, 4) NULL CHECK (weight_kg >= 0),
  goods_value NUMERIC(15, 2) NULL CHECK (goods_value >= 0),
  package_count INTEGER NULL CHECK (package_count >= 0),
  allocated_freight_amount NUMERIC(15, 2) NULL CHECK (allocated_freight_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consolidated_shipment_items_shipment_id
  ON public.consolidated_shipment_items(consolidated_shipment_id);
CREATE INDEX IF NOT EXISTS idx_consolidated_shipment_items_batch_id
  ON public.consolidated_shipment_items(batch_id);

DROP TRIGGER IF EXISTS trg_consolidated_shipment_items_updated_at ON public.consolidated_shipment_items;
CREATE TRIGGER trg_consolidated_shipment_items_updated_at
  BEFORE UPDATE ON public.consolidated_shipment_items
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.consolidated_shipment_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own consolidated_shipment_items" ON public.consolidated_shipment_items;
CREATE POLICY "Users manage own consolidated_shipment_items"
  ON public.consolidated_shipment_items
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
