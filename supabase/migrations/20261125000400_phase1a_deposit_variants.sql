-- Migration: 20261125000400_phase1a_deposit_variants.sql
-- Thêm cột deposit_variants vào supplier_quotes cho Giai đoạn 1A.1 (Biến thể cọc & Phải chuyển hôm nay)

ALTER TABLE public.supplier_quotes
  ADD COLUMN IF NOT EXISTS deposit_variants JSONB NOT NULL DEFAULT '[]'::jsonb;
