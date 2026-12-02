-- Use security-definer functions so the app receives an explicit deleted-row count.
-- The functions still enforce the Admin/Supervisor role inside the database.

CREATE OR REPLACE FUNCTION public.delete_call_option(option_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  IF NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only admins and supervisors can delete dropdown options';
  END IF;

  DELETE FROM public.call_options
  WHERE id = option_id;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_call_logs_in_range(range_start timestamptz, range_end timestamptz)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  IF NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only admins and supervisors can delete call reports';
  END IF;

  DELETE FROM public.call_logs
  WHERE created_at >= range_start
    AND created_at < range_end;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_call_option(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_call_option(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.delete_call_logs_in_range(timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_call_logs_in_range(timestamptz, timestamptz) TO authenticated;
