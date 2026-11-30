-- Migration: 20261125000900_phase1a_contingency_percent.sql
-- Tỷ lệ dự phòng phát sinh do shop tự nhập (để NULL khi chưa nhập, không mặc định số) cho khoảng giá vốn (1A.6)

ALTER TABLE public.procurement_batches
  ADD COLUMN IF NOT EXISTS contingency_percent NUMERIC(5, 2) NULL
    CHECK (contingency_percent >= 0 AND contingency_percent <= 100);
