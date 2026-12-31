-- Preserve dashboard-level history for 2027+ before Report deletes call-log details.
-- 2026 and earlier call logs remain permanently deletable; customer rows are never touched.

CREATE TABLE IF NOT EXISTS public.call_log_daily_summaries (
  call_date date NOT NULL,
  user_id uuid,
  creator_name text,
  owner_key text NOT NULL,
  call_type text NOT NULL,
  call_reason text NOT NULL,
  customer_type text NOT NULL CHECK (customer_type IN ('Old', 'New')),
  call_count bigint NOT NULL CHECK (call_count > 0),
  PRIMARY KEY (call_date, owner_key, call_type, call_reason, customer_type)
);

COMMENT ON TABLE public.call_log_daily_summaries IS
  'Compact daily call counts for Dashboard history; intentionally excludes customer identifiers and personal data.';

ALTER TABLE public.call_log_daily_summaries ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.call_log_daily_summaries FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.call_log_daily_summaries TO authenticated;

DROP POLICY IF EXISTS "admin_supervisor_or_owner_read_call_summaries" ON public.call_log_daily_summaries;
CREATE POLICY "admin_supervisor_or_owner_read_call_summaries"
  ON public.call_log_daily_summaries
  FOR SELECT TO authenticated
  USING (public.is_admin_or_supervisor() OR user_id = (SELECT auth.uid()));

-- The Dashboard receives daily aggregates from both remaining raw rows and archived summaries.
-- Regular users only receive rows owned by their authenticated account.
CREATE OR REPLACE FUNCTION public.get_dashboard_call_summary(
  p_range_start timestamptz,
  p_range_end timestamptz
)
RETURNS TABLE (
  call_date date,
  user_id uuid,
  creator_name text,
  call_type text,
  call_reason text,
  customer_type text,
  call_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to read dashboard data';
  END IF;
  IF p_range_start IS NULL OR p_range_end IS NULL OR p_range_end <= p_range_start THEN
    RAISE EXCEPTION 'A valid dashboard date range is required';
  END IF;
  IF p_range_start <> ((p_range_start AT TIME ZONE 'Asia/Yangon')::date::timestamp AT TIME ZONE 'Asia/Yangon')
    OR p_range_end <> ((p_range_end AT TIME ZONE 'Asia/Yangon')::date::timestamp AT TIME ZONE 'Asia/Yangon') THEN
    RAISE EXCEPTION 'Dashboard ranges must start and end at Yangon midnight';
  END IF;

  RETURN QUERY
  WITH combined AS (
    SELECT
      (logs.created_at AT TIME ZONE 'Asia/Yangon')::date AS call_date,
      logs.user_id,
      logs.creator_name,
      COALESCE(NULLIF(BTRIM(logs.call_type), ''), 'Unspecified') AS call_type,
      COALESCE(NULLIF(BTRIM(logs.call_reason), ''), 'Unspecified') AS call_reason,
      logs.customer_type,
      1::bigint AS call_count
    FROM public.call_logs AS logs
    WHERE logs.created_at >= p_range_start
      AND logs.created_at < p_range_end
      AND (public.is_admin_or_supervisor() OR logs.user_id = auth.uid())

    UNION ALL

    SELECT
      summaries.call_date,
      summaries.user_id,
      summaries.creator_name,
      summaries.call_type,
      summaries.call_reason,
      summaries.customer_type,
      summaries.call_count
    FROM public.call_log_daily_summaries AS summaries
    WHERE summaries.call_date >= (p_range_start AT TIME ZONE 'Asia/Yangon')::date
      AND summaries.call_date < (p_range_end AT TIME ZONE 'Asia/Yangon')::date
      AND (public.is_admin_or_supervisor() OR summaries.user_id = auth.uid())
  )
  SELECT
    combined.call_date,
    combined.user_id,
    combined.creator_name,
    combined.call_type,
    combined.call_reason,
    combined.customer_type,
    SUM(combined.call_count)::bigint AS call_count
  FROM combined
  GROUP BY
    combined.call_date,
    combined.user_id,
    combined.creator_name,
    combined.call_type,
    combined.call_reason,
    combined.customer_type
  ORDER BY combined.call_date, combined.creator_name, combined.call_type, combined.call_reason;
END;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_call_summary(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_call_summary(timestamptz, timestamptz) TO authenticated;

-- Report deletions archive only Yangon dates starting 2027-01-01. Older reports are deleted permanently.
-- The insert and delete run in one transaction: a failed archive prevents the deletion from committing.
CREATE OR REPLACE FUNCTION public.delete_call_logs_in_range(range_start timestamptz, range_end timestamptz)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
  archive_start timestamptz;
BEGIN
  IF NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only admins and supervisors can delete call reports';
  END IF;
  IF range_start IS NULL OR range_end IS NULL OR range_end <= range_start THEN
    RAISE EXCEPTION 'A valid call-report date range is required';
  END IF;

  -- Serialize report deletions so overlapping requests cannot archive the same raw rows twice.
  PERFORM pg_advisory_xact_lock(731942, 17001);

  archive_start := GREATEST(range_start, TIMESTAMPTZ '2027-01-01 00:00:00+06:30');

  IF archive_start < range_end THEN
    INSERT INTO public.call_log_daily_summaries AS existing_summaries (
      call_date,
      user_id,
      creator_name,
      owner_key,
      call_type,
      call_reason,
      customer_type,
      call_count
    )
    SELECT
      (logs.created_at AT TIME ZONE 'Asia/Yangon')::date AS call_date,
      logs.user_id,
      MAX(logs.creator_name) AS creator_name,
      CASE
        WHEN logs.user_id IS NOT NULL THEN 'user:' || logs.user_id::text
        ELSE 'legacy:' || COALESCE(NULLIF(BTRIM(logs.creator_name), ''), 'Unknown user')
      END AS owner_key,
      COALESCE(NULLIF(BTRIM(logs.call_type), ''), 'Unspecified') AS call_type,
      COALESCE(NULLIF(BTRIM(logs.call_reason), ''), 'Unspecified') AS call_reason,
      logs.customer_type,
      COUNT(*)::bigint AS call_count
    FROM public.call_logs AS logs
    WHERE logs.created_at >= archive_start
      AND logs.created_at < range_end
    GROUP BY
      (logs.created_at AT TIME ZONE 'Asia/Yangon')::date,
      logs.user_id,
      CASE
        WHEN logs.user_id IS NOT NULL THEN 'user:' || logs.user_id::text
        ELSE 'legacy:' || COALESCE(NULLIF(BTRIM(logs.creator_name), ''), 'Unknown user')
      END,
      COALESCE(NULLIF(BTRIM(logs.call_type), ''), 'Unspecified'),
      COALESCE(NULLIF(BTRIM(logs.call_reason), ''), 'Unspecified'),
      logs.customer_type
    ON CONFLICT (call_date, owner_key, call_type, call_reason, customer_type)
    DO UPDATE SET
      creator_name = EXCLUDED.creator_name,
      call_count = existing_summaries.call_count + EXCLUDED.call_count;
  END IF;

  DELETE FROM public.call_logs
  WHERE created_at >= range_start
    AND created_at < range_end;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_call_logs_in_range(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_call_logs_in_range(timestamptz, timestamptz) TO authenticated;

-- Create the app's safety marker last: if migration execution stops early, Report deletion stays blocked.
CREATE OR REPLACE FUNCTION public.call_log_archive_ready()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND public.is_admin_or_supervisor();
$$;

REVOKE ALL ON FUNCTION public.call_log_archive_ready() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_log_archive_ready() TO authenticated;
