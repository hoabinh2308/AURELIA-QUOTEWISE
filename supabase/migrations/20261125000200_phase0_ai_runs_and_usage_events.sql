-- Migration: 20261125000200_phase0_ai_runs_and_usage_events.sql
-- Bảng ghi nhận mỗi lượt gọi AI (ai_runs - không lưu nội dung chứng từ) và sự kiện sử dụng ẩn danh (usage_events)

CREATE TABLE IF NOT EXISTS public.ai_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_type TEXT NOT NULL,
  doc_type TEXT NULL,
  prompt_version TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL CHECK (output_tokens >= 0),
  total_tokens INTEGER NOT NULL CHECK (total_tokens >= 0),
  cost_usd NUMERIC(12, 8) NOT NULL CHECK (cost_usd >= 0),
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  file_hash TEXT NULL,
  validation_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'blocked_quota', 'blocked_config', 'validation_failed')),
  error_code TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.usage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name TEXT NOT NULL,
  duration_ms INTEGER NULL CHECK (duration_ms >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_runs_user_created_at ON public.ai_runs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_runs_created_at ON public.ai_runs(created_at);
CREATE INDEX IF NOT EXISTS idx_usage_events_created_at ON public.usage_events(created_at);

ALTER TABLE public.ai_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users insert own ai_runs" ON public.ai_runs;
CREATE POLICY "Users insert own ai_runs"
  ON public.ai_runs
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users view own ai_runs" ON public.ai_runs;
CREATE POLICY "Users view own ai_runs"
  ON public.ai_runs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Authenticated insert anonymous usage_events" ON public.usage_events;
CREATE POLICY "Authenticated insert anonymous usage_events"
  ON public.usage_events
  FOR INSERT
  TO authenticated
  WITH CHECK (true);
