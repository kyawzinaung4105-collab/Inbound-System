-- Keep the detailed fields needed by "Call History for This Phone Number"
-- when 2027+ report call_logs are removed. Customer master rows are untouched.
CREATE TABLE IF NOT EXISTS public.call_log_phone_history (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  call_type text NOT NULL,
  call_reason text NOT NULL,
  customer_type text NOT NULL CHECK (customer_type IN ('Old', 'New')),
  remark text,
  creator_name text,
  phone_snapshot text NOT NULL,
  customer_name_snapshot text,
  branch_name_snapshot text,
  branch_type_snapshot text
);

COMMENT ON TABLE public.call_log_phone_history IS
  'Restricted archive of up to 50 latest 2027+ per-call records per phone for the current history screen; no customer master records are deleted.';

CREATE INDEX IF NOT EXISTS idx_call_log_phone_history_phone_created
  ON public.call_log_phone_history (phone_snapshot, created_at DESC);

ALTER TABLE public.call_log_phone_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.call_log_phone_history FROM PUBLIC, anon, authenticated;

-- Keep the existing RPC response shape. Archived rows do not retain user_id;
-- creator_name remains available for the phone history display.
CREATE OR REPLACE FUNCTION public.get_phone_call_history(p_phone text)
RETURNS TABLE (
  id uuid,
  customer_id uuid,
  created_at timestamptz,
  user_id uuid,
  call_type text,
  call_reason text,
  customer_type text,
  remark text,
  creator_name text,
  phone_snapshot text,
  customer_name_snapshot text,
  branch_name_snapshot text,
  branch_type_snapshot text,
  client_id text,
  customer_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    history.id,
    history.customer_id,
    history.created_at,
    history.user_id,
    history.call_type,
    history.call_reason,
    history.customer_type,
    history.remark,
    history.creator_name,
    history.phone_snapshot,
    history.customer_name_snapshot,
    history.branch_name_snapshot,
    history.branch_type_snapshot,
    history.client_id,
    history.customer_name
  FROM (
    SELECT
      logs.id,
      logs.customer_id,
      logs.created_at,
      logs.user_id,
      logs.call_type,
      logs.call_reason,
      logs.customer_type,
      logs.remark,
      logs.creator_name,
      logs.phone_snapshot,
      logs.customer_name_snapshot,
      logs.branch_name_snapshot,
      logs.branch_type_snapshot,
      customers.client_id,
      COALESCE(logs.customer_name_snapshot, customers.customer_name) AS customer_name
    FROM public.call_logs AS logs
    LEFT JOIN public.customers AS customers ON customers.id = logs.customer_id
    WHERE auth.uid() IS NOT NULL
      AND p_phone ~ '^9[2-9][0-9]{6,8}$'
      AND (
        logs.phone_snapshot = p_phone
        OR (logs.phone_snapshot IS NULL AND customers.phone = p_phone)
      )

    UNION ALL

    SELECT
      history_rows.id,
      history_rows.customer_id,
      history_rows.created_at,
      NULL::uuid AS user_id,
      history_rows.call_type,
      history_rows.call_reason,
      history_rows.customer_type,
      history_rows.remark,
      history_rows.creator_name,
      history_rows.phone_snapshot,
      history_rows.customer_name_snapshot,
      history_rows.branch_name_snapshot,
      history_rows.branch_type_snapshot,
      customers.client_id,
      COALESCE(history_rows.customer_name_snapshot, customers.customer_name) AS customer_name
    FROM public.call_log_phone_history AS history_rows
    LEFT JOIN public.customers AS customers ON customers.id = history_rows.customer_id
    WHERE auth.uid() IS NOT NULL
      AND p_phone ~ '^9[2-9][0-9]{6,8}$'
      AND history_rows.phone_snapshot = p_phone
  ) AS history
  ORDER BY history.created_at DESC, history.id DESC
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.get_phone_call_history(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_phone_call_history(text) TO authenticated;

-- Archive selected 2027+ history and Dashboard aggregates atomically before deleting call_logs.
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

  -- Serialize report deletions so overlapping requests cannot archive the same rows twice.
  PERFORM pg_advisory_xact_lock(731942, 17001);

  archive_start := GREATEST(range_start, TIMESTAMPTZ '2027-01-01 00:00:00+06:30');

  IF archive_start < range_end THEN
    INSERT INTO public.call_log_phone_history (
      id,
      customer_id,
      created_at,
      call_type,
      call_reason,
      customer_type,
      remark,
      creator_name,
      phone_snapshot,
      customer_name_snapshot,
      branch_name_snapshot,
      branch_type_snapshot
    )
    SELECT
      logs.id,
      logs.customer_id,
      logs.created_at,
      logs.call_type,
      logs.call_reason,
      logs.customer_type,
      logs.remark,
      logs.creator_name,
      COALESCE(logs.phone_snapshot, customers.phone),
      COALESCE(logs.customer_name_snapshot, customers.customer_name),
      COALESCE(logs.branch_name_snapshot, customers.branch_name),
      COALESCE(logs.branch_type_snapshot, customers.branch_type)
    FROM public.call_logs AS logs
    LEFT JOIN public.customers AS customers ON customers.id = logs.customer_id
    WHERE logs.created_at >= archive_start
      AND logs.created_at < range_end
    ON CONFLICT (id) DO NOTHING;

    -- The phone-history UI itself shows at most 50 rows per number. Keeping the
    -- latest 50 archived rows per phone preserves its visible result while
    -- preventing this detail archive from growing without bound per customer.
    DELETE FROM public.call_log_phone_history AS stale_history
    WHERE stale_history.id IN (
      SELECT ranked.id
      FROM (
        SELECT
          history_rows.id,
          ROW_NUMBER() OVER (
            PARTITION BY history_rows.phone_snapshot
            ORDER BY history_rows.created_at DESC, history_rows.id DESC
          ) AS retention_rank
        FROM public.call_log_phone_history AS history_rows
        WHERE history_rows.phone_snapshot IN (
          SELECT DISTINCT affected.phone_snapshot
          FROM public.call_log_phone_history AS affected
          WHERE affected.created_at >= archive_start
            AND affected.created_at < range_end
        )
      ) AS ranked
      WHERE ranked.retention_rank > 50
    );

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

-- The app checks this new marker before deletion; the previous archive marker alone is insufficient.
CREATE OR REPLACE FUNCTION public.phone_call_history_archive_ready()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND public.is_admin_or_supervisor();
$$;

REVOKE ALL ON FUNCTION public.phone_call_history_archive_ready() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.phone_call_history_archive_ready() TO authenticated;
