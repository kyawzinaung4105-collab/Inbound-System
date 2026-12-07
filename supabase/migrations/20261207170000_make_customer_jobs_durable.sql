-- Persist customer import/export work in Postgres so it survives browser tabs,
-- reloads, and client disconnects. pg_cron advances each job in bounded batches.

ALTER TABLE public.customer_import_history
  ADD COLUMN IF NOT EXISTS staged_rows integer NOT NULL DEFAULT 0;

ALTER TABLE public.customer_import_history
  ADD COLUMN IF NOT EXISTS worker_ready boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.customer_import_job_rows (
  job_id uuid NOT NULL REFERENCES public.customer_import_history(id) ON DELETE CASCADE,
  row_number integer NOT NULL CHECK (row_number > 0),
  row_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, row_number)
);

ALTER TABLE public.customer_import_job_rows ENABLE ROW LEVEL SECURITY;
GRANT INSERT ON public.customer_import_job_rows TO authenticated;

DROP POLICY IF EXISTS "admin_supervisor_stage_own_customer_import_rows" ON public.customer_import_job_rows;
CREATE POLICY "admin_supervisor_stage_own_customer_import_rows"
  ON public.customer_import_job_rows
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin_or_supervisor()
    AND EXISTS (
      SELECT 1
      FROM public.customer_import_history AS history
      WHERE history.id = job_id
        AND history.user_id = auth.uid()
        AND history.status = 'running'
    )
  );

CREATE OR REPLACE FUNCTION public.update_customer_import_staging(p_job_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  staged_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only administrators and supervisors can stage customer imports.';
  END IF;

  SELECT count(*)::integer
    INTO staged_count
  FROM public.customer_import_job_rows
  WHERE job_id = p_job_id;

  UPDATE public.customer_import_history
  SET staged_rows = staged_count,
      worker_ready = (staged_count = total_rows),
      error_message = CASE WHEN staged_count = total_rows THEN NULL ELSE error_message END
  WHERE id = p_job_id
    AND user_id = auth.uid()
    AND status = 'running';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import job not found or no longer active.';
  END IF;

  RETURN staged_count;
END;
$$;

REVOKE ALL ON FUNCTION public.update_customer_import_staging(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_customer_import_staging(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.customer_export_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name text NOT NULL,
  total_rows bigint NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  exported_rows bigint NOT NULL DEFAULT 0 CHECK (exported_rows >= 0),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  error_message text,
  last_phone text,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_customer_export_jobs_created_at
  ON public.customer_export_jobs (created_at DESC);

ALTER TABLE public.customer_export_jobs ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.customer_export_jobs TO authenticated;

DROP POLICY IF EXISTS "admin_supervisor_select_customer_export_jobs" ON public.customer_export_jobs;
CREATE POLICY "admin_supervisor_select_customer_export_jobs"
  ON public.customer_export_jobs
  FOR SELECT TO authenticated
  USING (public.is_admin_or_supervisor());

CREATE TABLE IF NOT EXISTS public.customer_export_job_rows (
  job_id uuid NOT NULL REFERENCES public.customer_export_jobs(id) ON DELETE CASCADE,
  row_number bigint NOT NULL CHECK (row_number > 0),
  phone text NOT NULL,
  customer_name text,
  client_id text,
  nrc_no text,
  detail_address text,
  village text,
  branch_name text,
  branch_type text,
  PRIMARY KEY (job_id, row_number)
);

ALTER TABLE public.customer_export_job_rows ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.customer_export_job_rows TO authenticated;

DROP POLICY IF EXISTS "admin_supervisor_select_customer_export_job_rows" ON public.customer_export_job_rows;
CREATE POLICY "admin_supervisor_select_customer_export_job_rows"
  ON public.customer_export_job_rows
  FOR SELECT TO authenticated
  USING (public.is_admin_or_supervisor());

CREATE OR REPLACE FUNCTION public.create_customer_export_job(p_file_name text, p_user_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  created_job public.customer_export_jobs%ROWTYPE;
  customer_count bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only administrators and supervisors can export customer data.';
  END IF;

  SELECT count(*) INTO customer_count FROM public.customers;

  INSERT INTO public.customer_export_jobs (file_name, total_rows, user_id, user_email)
  VALUES (
    COALESCE(NULLIF(btrim(p_file_name), ''), 'customer-data.xlsx'),
    customer_count,
    auth.uid(),
    NULLIF(btrim(p_user_email), '')
  )
  RETURNING * INTO created_job;

  RETURN jsonb_build_object(
    'id', created_job.id,
    'file_name', created_job.file_name,
    'total_rows', created_job.total_rows,
    'exported_rows', created_job.exported_rows,
    'status', created_job.status,
    'created_at', created_job.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_customer_export_job(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_customer_export_job(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.process_customer_data_jobs()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  import_job public.customer_import_history%ROWTYPE;
  import_row record;
  import_cursor integer;
  import_failed boolean;
  failure_message text;
  export_job public.customer_export_jobs%ROWTYPE;
  customer_row public.customers%ROWTYPE;
  export_cursor bigint;
  export_last_phone text;
  export_count integer;
  has_more boolean;
BEGIN
  -- Prevent overlapping cron/browser worker invocations from claiming the same jobs.
  IF NOT pg_try_advisory_xact_lock(842017, 1) THEN
    RETURN;
  END IF;

  -- Process at most one import batch per invocation. Each source row is upserted
  -- individually and in original order; input rows are never deduplicated.
  FOR import_job IN
    SELECT *
    FROM public.customer_import_history
    WHERE status = 'running'
      AND worker_ready = true
      AND staged_rows = total_rows
    ORDER BY created_at, id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  LOOP
    import_cursor := import_job.imported_rows;
    import_failed := false;
    failure_message := NULL;

    FOR import_row IN
      SELECT row_number, row_data
      FROM public.customer_import_job_rows
      WHERE job_id = import_job.id
        AND row_number > import_cursor
      ORDER BY row_number
      LIMIT 1000
    LOOP
      BEGIN
        INSERT INTO public.customers (
          phone,
          customer_name,
          client_id,
          nrc_no,
          detail_address,
          village,
          branch_name,
          updated_at
        ) VALUES (
          import_row.row_data ->> 'phone',
          import_row.row_data ->> 'customer_name',
          import_row.row_data ->> 'client_id',
          import_row.row_data ->> 'nrc_no',
          import_row.row_data ->> 'detail_address',
          import_row.row_data ->> 'village',
          import_row.row_data ->> 'branch_name',
          now()
        )
        ON CONFLICT (phone) DO UPDATE SET
          customer_name = EXCLUDED.customer_name,
          client_id = EXCLUDED.client_id,
          nrc_no = EXCLUDED.nrc_no,
          detail_address = EXCLUDED.detail_address,
          village = EXCLUDED.village,
          branch_name = EXCLUDED.branch_name,
          updated_at = now();
      EXCEPTION WHEN OTHERS THEN
        import_failed := true;
        failure_message := SQLERRM;
        EXIT;
      END;

      import_cursor := import_cursor + 1;
    END LOOP;

    IF import_failed THEN
      UPDATE public.customer_import_history
      SET imported_rows = import_cursor,
          status = 'failed',
          error_message = failure_message,
          completed_at = now()
      WHERE id = import_job.id;
    ELSIF import_cursor >= import_job.total_rows THEN
      UPDATE public.customer_import_history
      SET imported_rows = import_job.total_rows,
          status = 'completed',
          error_message = NULL,
          completed_at = now()
      WHERE id = import_job.id;

      DELETE FROM public.customer_import_job_rows WHERE job_id = import_job.id;
    ELSE
      UPDATE public.customer_import_history
      SET imported_rows = import_cursor,
          error_message = NULL
      WHERE id = import_job.id;
    END IF;
  END LOOP;

  -- Persist export snapshots in bounded chunks. A completed export can be
  -- downloaded later, even if every browser tab was closed while it ran.
  FOR export_job IN
    SELECT *
    FROM public.customer_export_jobs
    WHERE status = 'running'
    ORDER BY created_at, id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      export_cursor := export_job.exported_rows;
      export_last_phone := export_job.last_phone;
      export_count := 0;

      FOR customer_row IN
        SELECT *
        FROM public.customers
        WHERE export_last_phone IS NULL OR phone > export_last_phone
        ORDER BY phone
        LIMIT 2500
      LOOP
        export_cursor := export_cursor + 1;
        INSERT INTO public.customer_export_job_rows (
          job_id, row_number, phone, customer_name, client_id, nrc_no,
          detail_address, village, branch_name, branch_type
        ) VALUES (
          export_job.id, export_cursor, customer_row.phone, customer_row.customer_name,
          customer_row.client_id, customer_row.nrc_no, customer_row.detail_address,
          customer_row.village, customer_row.branch_name, customer_row.branch_type
        );
        export_last_phone := customer_row.phone;
        export_count := export_count + 1;
      END LOOP;

      IF export_count = 0 THEN
        UPDATE public.customer_export_jobs
        SET exported_rows = export_cursor,
            total_rows = export_cursor,
            status = 'completed',
            error_message = NULL,
            completed_at = now()
        WHERE id = export_job.id;
      ELSE
        SELECT EXISTS (
          SELECT 1 FROM public.customers
          WHERE phone > export_last_phone
        ) INTO has_more;

        UPDATE public.customer_export_jobs
        SET exported_rows = export_cursor,
            total_rows = GREATEST(total_rows, export_cursor),
            last_phone = export_last_phone,
            status = CASE WHEN has_more THEN 'running' ELSE 'completed' END,
            error_message = NULL,
            completed_at = CASE WHEN has_more THEN NULL ELSE now() END
        WHERE id = export_job.id;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.customer_export_jobs
      SET status = 'failed', error_message = SQLERRM, completed_at = now()
      WHERE id = export_job.id;
    END;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.process_customer_data_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_customer_data_jobs() TO postgres;

CREATE OR REPLACE FUNCTION public.kick_customer_data_worker()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only administrators and supervisors can advance customer data jobs.';
  END IF;

  PERFORM public.process_customer_data_jobs();
END;
$$;

REVOKE ALL ON FUNCTION public.kick_customer_data_worker() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kick_customer_data_worker() TO authenticated;

-- Hosted Supabase supports pg_cron. The database worker needs no browser session,
-- Edge Function secret, or running client to keep advancing ready jobs.
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'process-customer-data-jobs'
  ) THEN
    PERFORM cron.schedule(
      'process-customer-data-jobs',
      '* * * * *',
      'SELECT public.process_customer_data_jobs();'
    );
  END IF;
END;
$$;
