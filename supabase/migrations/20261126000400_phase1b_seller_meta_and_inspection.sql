-- Phase 1B.8: Kế hoạch kiểm hàng trên supplier_quotes (cùng seller_type và payee_name đã có)

ALTER TABLE public.supplier_quotes
  ADD COLUMN IF NOT EXISTS inspection_plan TEXT NULL;
