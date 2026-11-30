-- Migration: 20261125001000_phase1a_quote_language_and_translation.sql
-- Lưu ngôn ngữ gốc (source_language) và bản dịch tiếng Việt song song (translated_text) (1A.8)

ALTER TABLE public.supplier_quotes
  ADD COLUMN IF NOT EXISTS source_language TEXT NULL,
  ADD COLUMN IF NOT EXISTS translated_text TEXT NULL;
