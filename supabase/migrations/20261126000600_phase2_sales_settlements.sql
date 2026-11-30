-- Giai đoạn 2.5: Bảng quyết toán phía bán (sales_settlements) tách 3 trường hoa hồng và quảng cáo

CREATE TABLE IF NOT EXISTS public.sales_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.procurement_batches(id) ON DELETE CASCADE,
  order_ref TEXT NOT NULL,
  platform_name TEXT NULL,
  sold_qty INTEGER NULL CHECK (sold_qty > 0),
  customer_paid_amount NUMERIC(15, 2) NULL CHECK (customer_paid_amount >= 0),
  platform_subsidy_amount NUMERIC(15, 2) NULL CHECK (platform_subsidy_amount >= 0),
  settlement_amount NUMERIC(15, 2) NULL CHECK (settlement_amount >= 0),
  commission_setting_percent NUMERIC(7, 4) NULL
    CHECK (commission_setting_percent >= 0 AND commission_setting_percent <= 100),
  commission_displayed_percent NUMERIC(7, 4) NULL
    CHECK (commission_displayed_percent >= 0 AND commission_displayed_percent <= 100),
  commission_actual_amount NUMERIC(15, 2) NULL CHECK (commission_actual_amount >= 0),
  ads_cost_amount NUMERIC(15, 2) NULL CHECK (ads_cost_amount >= 0),
  external_ads_cost_amount NUMERIC(15, 2) NULL CHECK (external_ads_cost_amount >= 0),
  refund_amount NUMERIC(15, 2) NULL CHECK (refund_amount >= 0),
  packaging_cost_amount NUMERIC(15, 2) NULL CHECK (packaging_cost_amount >= 0),
  other_selling_cost_amount NUMERIC(15, 2) NULL CHECK (other_selling_cost_amount >= 0),
  settlement_status TEXT NOT NULL DEFAULT 'pending_settlement'
    CHECK (settlement_status IN ('pending_settlement', 'settled', 'refunded')),
  settled_at TIMESTAMPTZ NULL,
  source_ref TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_settlements_batch_id
  ON public.sales_settlements(batch_id);
CREATE INDEX IF NOT EXISTS idx_sales_settlements_user_id
  ON public.sales_settlements(user_id);

DROP TRIGGER IF EXISTS trg_sales_settlements_updated_at ON public.sales_settlements;
CREATE TRIGGER trg_sales_settlements_updated_at
  BEFORE UPDATE ON public.sales_settlements
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.sales_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own sales_settlements" ON public.sales_settlements;
CREATE POLICY "Users manage own sales_settlements"
  ON public.sales_settlements
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
