BEGIN;

REVOKE SELECT ON TABLE public.technician_profiles FROM PUBLIC, anon;
REVOKE SELECT (user_id, application_id, updated_at)
  ON TABLE public.technician_profiles FROM anon;
GRANT SELECT (
  id, name, phone, city, areas, categories, description, photos,
  created_at, is_published
) ON TABLE public.technician_profiles TO anon;

ALTER TABLE private.report_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.admin_unpublish_technician_from_report(p_report_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_profile_id uuid;
  v_profile_name text;
  v_application_id uuid;
  v_is_published boolean;
  v_updated integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT p.id, p.name, p.application_id, p.is_published
  INTO v_profile_id, v_profile_name, v_application_id, v_is_published
  FROM public.technician_reports AS r
  JOIN public.technician_profiles AS p ON p.id = r.profile_id
  WHERE r.id = p_report_id
  FOR UPDATE OF r, p;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('unpublished', false, 'reason', 'profile_not_found');
  END IF;

  IF v_application_id IS NULL THEN
    RETURN jsonb_build_object('unpublished', false, 'reason', 'application_link_missing');
  END IF;

  IF NOT v_is_published THEN
    RETURN jsonb_build_object('unpublished', false, 'reason', 'already_unpublished');
  END IF;

  UPDATE public.technician_applications
  SET status = 'pending', reviewed_at = now()
  WHERE id = v_application_id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'Linked technician application was not updated';
  END IF;

  UPDATE public.technician_reports
  SET status = 'reviewed', reviewed_at = now()
  WHERE id = p_report_id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'Technician report was not updated';
  END IF;

  RETURN jsonb_build_object(
    'unpublished', true,
    'profile_id', v_profile_id,
    'technician_name', v_profile_name,
    'report_status', 'reviewed'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_unpublish_technician_from_report(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_unpublish_technician_from_report(uuid)
  TO authenticated;

DO $verify$
BEGIN
  IF has_column_privilege('anon','public.technician_profiles','user_id','SELECT')
     OR has_column_privilege('anon','public.technician_profiles','application_id','SELECT')
     OR has_column_privilege('anon','public.technician_profiles','updated_at','SELECT') THEN
    RAISE EXCEPTION 'Anonymous access to internal technician profile columns remains';
  END IF;
  IF NOT has_column_privilege('anon','public.technician_profiles','is_published','SELECT')
     OR NOT has_column_privilege('anon','public.technician_profiles','created_at','SELECT') THEN
    RAISE EXCEPTION 'Permissions required by published_technicians are missing';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.report_rate_limits'::regclass) THEN
    RAISE EXCEPTION 'RLS is not enabled on private.report_rate_limits';
  END IF;
END;
$verify$;

COMMIT;