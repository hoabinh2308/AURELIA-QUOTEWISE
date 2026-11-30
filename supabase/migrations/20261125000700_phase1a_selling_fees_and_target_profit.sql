-- Migration: 20261125000700_phase1a_selling_fees_and_target_profit.sql
-- Trần giá vốn (target_profit_per_unit) và danh sách dòng phí bán (selling_fee_lines) cho đợt nhập (1A.4)

ALTER TABLE public.procurement_batches
  ADD COLUMN IF NOT EXISTS target_profit_per_unit NUMERIC(15, 2) NULL,
  ADD COLUMN IF NOT EXISTS selling_fee_lines JSONB NOT NULL DEFAULT '[]'::jsonb;
