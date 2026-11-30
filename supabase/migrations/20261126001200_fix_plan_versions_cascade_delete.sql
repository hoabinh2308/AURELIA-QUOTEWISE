-- Allow cascading deletes when a parent batch or user is deleted,
-- while keeping direct UPDATE/DELETE on plan_versions strictly blocked.

CREATE OR REPLACE FUNCTION public.prevent_plan_version_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'plan_versions is immutable; create a new version instead';
END;
$$ LANGUAGE plpgsql;
