BEGIN;

CREATE OR REPLACE FUNCTION public.enqueue_orphan_report_photo_cleanup(p_photo_path text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_report_id uuid;
BEGIN
  IF p_photo_path IS NULL
     OR p_photo_path !~ '^reports/[0-9a-fA-F-]{36}[.](jpg|png|webp)$' THEN
    RETURN jsonb_build_object('queued', false, 'reason', 'unsafe_photo_path');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_photo_path, 0));

  IF EXISTS (
    SELECT 1
    FROM public.technician_reports r
    WHERE r.photo_path = p_photo_path
  ) THEN
    RETURN jsonb_build_object('queued', false, 'reason', 'photo_is_referenced');
  END IF;

  IF EXISTS (
    SELECT 1
    FROM private.report_photo_cleanup_queue q
    WHERE q.photo_path = p_photo_path
  ) THEN
    RETURN jsonb_build_object('queued', true, 'already_queued', true);
  END IF;

  v_report_id := gen_random_uuid();

  INSERT INTO private.report_photo_cleanup_queue(report_id, photo_path)
  VALUES (v_report_id, p_photo_path);

  RETURN jsonb_build_object('queued', true, 'already_queued', false);
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_orphan_report_photo_cleanup(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_orphan_report_photo_cleanup(text)
TO service_role;

COMMIT;
