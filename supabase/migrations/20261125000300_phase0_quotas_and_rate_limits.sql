-- Migration: 20261125000300_phase0_quotas_and_rate_limits.sql
-- Kiểm tra trần chi phí AI toàn hệ thống trong ngày và giới hạn tần suất đăng ký

CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_key TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_lookup ON public.auth_rate_limits(action_key, ip_hash, created_at);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.get_ai_system_spend_today(p_since TIMESTAMPTZ)
RETURNS NUMERIC AS $$
  SELECT COALESCE(SUM(cost_usd), 0)
  FROM public.ai_runs
  WHERE created_at >= p_since;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_ai_system_spend_today(TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ai_system_spend_today(TIMESTAMPTZ) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_and_record_register_attempt(
  p_ip_hash TEXT,
  p_max_attempts INTEGER,
  p_window_seconds INTEGER
)
RETURNS BOOLEAN AS $$
DECLARE
  recent_count INTEGER;
BEGIN
  DELETE FROM public.auth_rate_limits
  WHERE created_at < now() - make_interval(secs => GREATEST(p_window_seconds, 3600));

  SELECT COUNT(*) INTO recent_count
  FROM public.auth_rate_limits
  WHERE action_key = 'register'
    AND ip_hash = p_ip_hash
    AND created_at >= now() - make_interval(secs => p_window_seconds);

  IF recent_count >= p_max_attempts THEN
    RETURN false;
  END IF;

  INSERT INTO public.auth_rate_limits (action_key, ip_hash)
  VALUES ('register', p_ip_hash);

  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.check_and_record_register_attempt(TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_and_record_register_attempt(TEXT, INTEGER, INTEGER) TO anon, authenticated;
