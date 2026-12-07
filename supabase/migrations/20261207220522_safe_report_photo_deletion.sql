BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

CREATE TABLE IF NOT EXISTS private.report_photo_cleanup_queue (
  report_id uuid PRIMARY KEY,
  photo_path text NOT NULL UNIQUE,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  last_error text
);

ALTER TABLE private.report_photo_cleanup_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.report_photo_cleanup_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.report_photo_cleanup_queue TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS technician_reports_photo_path_unique
ON public.technician_reports (btrim(photo_path))
WHERE photo_path IS NOT NULL AND btrim(photo_path) <> '';

CREATE OR REPLACE FUNCTION public.guard_report_photo_path_reuse()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.photo_path IS NULL OR btrim(NEW.photo_path) = '' THEN
    RETURN NEW;
  END IF;

  NEW.photo_path := btrim(NEW.photo_path);

  IF NEW.photo_path !~ '^reports/[0-9a-fA-F-]{36}[.](jpg|png|webp)$' THEN
    RAISE EXCEPTION 'Invalid report evidence path';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.photo_path, 0));

  IF EXISTS (
    SELECT 1
    FROM private.report_photo_cleanup_queue q
    WHERE q.photo_path = NEW.photo_path
  ) THEN
    RAISE EXCEPTION 'Report evidence path is pending cleanup';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.technician_reports r
    WHERE r.photo_path = NEW.photo_path
      AND r.id IS DISTINCT FROM NEW.id
  ) THEN
    RAISE EXCEPTION 'Report evidence path is already in use';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_report_photo_path_reuse
ON public.technician_reports;

CREATE TRIGGER guard_report_photo_path_reuse
BEFORE INSERT OR UPDATE OF photo_path
ON public.technician_reports
FOR EACH ROW
EXECUTE FUNCTION public.guard_report_photo_path_reuse();

CREATE OR REPLACE FUNCTION public.delete_technician_report_atomic(p_report_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_status text;
  v_path text;
  v_deleted integer;
BEGIN
  SELECT r.status, NULLIF(btrim(r.photo_path), '')
    INTO v_status, v_path
  FROM public.technician_reports r
  WHERE r.id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('deleted', false, 'reason', 'not_found');
  END IF;

  IF v_status NOT IN ('reviewed', 'dismissed') THEN
    RETURN jsonb_build_object('deleted', false, 'reason', 'not_reviewed');
  END IF;

  IF v_path IS NOT NULL THEN
    IF v_path !~ '^reports/[0-9a-fA-F-]{36}[.](jpg|png|webp)$' THEN
      RETURN jsonb_build_object('deleted', false, 'reason', 'unsafe_photo_path');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(v_path, 0));

    IF EXISTS (
      SELECT 1
      FROM public.technician_reports r
      WHERE r.photo_path = v_path
        AND r.id <> p_report_id
    ) THEN
      RETURN jsonb_build_object('deleted', false, 'reason', 'photo_path_in_use');
    END IF;

    IF EXISTS (
      SELECT 1
      FROM private.report_photo_cleanup_queue q
      WHERE q.photo_path = v_path
    ) THEN
      RETURN jsonb_build_object('deleted', false, 'reason', 'photo_already_queued');
    END IF;

    INSERT INTO private.report_photo_cleanup_queue(report_id, photo_path)
    VALUES (p_report_id, v_path);
  END IF;

  DELETE FROM public.technician_reports
  WHERE id = p_report_id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted', v_deleted = 1,
    'cleanup_pending', v_path IS NOT NULL
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_report_photo_cleanup()
RETURNS TABLE(report_id uuid, photo_path text, lease_token uuid)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_report_id uuid;
  v_token uuid := gen_random_uuid();
BEGIN
  SELECT q.report_id
    INTO v_report_id
  FROM private.report_photo_cleanup_queue q
  WHERE q.lease_until IS NULL OR q.lease_until < now()
  ORDER BY q.created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_report_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE private.report_photo_cleanup_queue q
  SET lease_token = v_token,
      lease_until = now() + interval '5 minutes',
      attempts = q.attempts + 1
  WHERE q.report_id = v_report_id
  RETURNING q.report_id, q.photo_path, q.lease_token;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_report_photo_cleanup(
  p_report_id uuid,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM private.report_photo_cleanup_queue
  WHERE report_id = p_report_id
    AND lease_token = p_lease_token;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_report_photo_cleanup(
  p_report_id uuid,
  p_lease_token uuid,
  p_error text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_updated integer;
BEGIN
  UPDATE private.report_photo_cleanup_queue
  SET lease_token = NULL,
      lease_until = NULL,
      last_error = left(coalesce(p_error, 'Unknown storage cleanup error'), 1000)
  WHERE report_id = p_report_id
    AND lease_token = p_lease_token;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_report_photo_cleanups()
RETURNS TABLE(
  report_id uuid,
  photo_path text,
  attempts integer,
  created_at timestamptz,
  last_error text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT q.report_id, q.photo_path, q.attempts, q.created_at, q.last_error
  FROM private.report_photo_cleanup_queue q
  ORDER BY q.created_at;
$function$;

REVOKE ALL ON FUNCTION public.delete_technician_report_atomic(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_report_photo_cleanup() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_report_photo_cleanup(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_report_photo_cleanup(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_report_photo_cleanups() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.delete_technician_report_atomic(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_report_photo_cleanup() TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_report_photo_cleanup(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_report_photo_cleanup(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_report_photo_cleanups() TO service_role;

REVOKE UPDATE ON TABLE public.technician_reports FROM authenticated;
GRANT UPDATE (status, reviewed_at) ON TABLE public.technician_reports TO authenticated;

DO $verify$
BEGIN
  IF has_table_privilege('anon', 'public.technician_reports', 'DELETE')
     OR has_table_privilege('authenticated', 'public.technician_reports', 'DELETE')
     OR has_table_privilege('anon', 'public.technician_reports', 'INSERT')
     OR has_table_privilege('anon', 'public.technician_reports', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.technician_reports', 'INSERT')
     OR has_table_privilege('authenticated', 'public.technician_reports', 'UPDATE')
     OR has_column_privilege('anon', 'public.technician_reports', 'photo_path', 'INSERT')
     OR has_column_privilege('authenticated', 'public.technician_reports', 'photo_path', 'INSERT')
     OR has_column_privilege('authenticated', 'public.technician_reports', 'photo_path', 'UPDATE') THEN
    RAISE EXCEPTION 'Unexpected public write privilege remains on technician_reports';
  END IF;

  IF NOT has_column_privilege('authenticated', 'public.technician_reports', 'status', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.technician_reports', 'reviewed_at', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'private.report_photo_cleanup_queue', 'SELECT')
     OR NOT has_table_privilege('service_role', 'private.report_photo_cleanup_queue', 'INSERT')
     OR NOT has_table_privilege('service_role', 'private.report_photo_cleanup_queue', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'private.report_photo_cleanup_queue', 'DELETE') THEN
    RAISE EXCEPTION 'Required report cleanup privileges are missing';
  END IF;
END;
$verify$;

COMMIT;
