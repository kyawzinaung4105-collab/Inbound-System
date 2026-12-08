/*
  INBOUND SYSTEM - MASTER DATABASE FIX
  Run this entire file once in Supabase SQL Editor.
  It is safe to run again because it uses IF NOT EXISTS / DROP POLICY.
*/

-- ============================================================
-- 0. Ensure the original application tables exist
-- ============================================================
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  customer_name text,
  client_id text,
  nrc_no text,
  detail_address text,
  village text,
  branch_name text,
  branch_type text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.call_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  call_type text NOT NULL,
  call_reason text NOT NULL,
  remark text,
  creator_name text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.call_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('call_type', 'call_reason')),
  label text NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE (category, label)
);

CREATE INDEX IF NOT EXISTS idx_call_logs_customer ON public.call_logs(customer_id);
CREATE INDEX IF NOT EXISTS idx_call_logs_created ON public.call_logs(created_at DESC);

INSERT INTO public.call_options (category, label) VALUES
  ('call_type', 'Complaint'),
  ('call_type', 'Inquiry'),
  ('call_type', 'Service Request'),
  ('call_reason', 'Billing Issue'),
  ('call_reason', 'Product Question'),
  ('call_reason', 'Technical Support')
ON CONFLICT (category, label) DO NOTHING;

-- ============================================================
-- 1. Ensure the existing tables have the columns used by the app
-- ============================================================
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS branch_type text;

ALTER TABLE public.call_logs
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_type text,
  ADD COLUMN IF NOT EXISTS phone_snapshot text,
  ADD COLUMN IF NOT EXISTS customer_name_snapshot text,
  ADD COLUMN IF NOT EXISTS branch_name_snapshot text,
  ADD COLUMN IF NOT EXISTS branch_type_snapshot text;

ALTER TABLE public.call_logs
  ALTER COLUMN user_id SET DEFAULT auth.uid(),
  ALTER COLUMN customer_type SET DEFAULT 'New';

-- Fill Old/New for old records before making the column required.
WITH ranked_calls AS (
  SELECT id,
         row_number() OVER (PARTITION BY customer_id ORDER BY created_at ASC, id ASC) AS call_number
  FROM public.call_logs
)
UPDATE public.call_logs AS logs
SET customer_type = CASE WHEN ranked_calls.call_number = 1 THEN 'New' ELSE 'Old' END
FROM ranked_calls
WHERE logs.id = ranked_calls.id
  AND logs.customer_type IS NULL;

UPDATE public.call_logs
SET customer_type = 'New'
WHERE customer_type IS NULL;

ALTER TABLE public.call_logs
  ALTER COLUMN customer_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'call_logs_customer_type_check'
      AND conrelid = 'public.call_logs'::regclass
  ) THEN
    ALTER TABLE public.call_logs
      ADD CONSTRAINT call_logs_customer_type_check
      CHECK (customer_type IN ('Old', 'New'));
  END IF;
END $$;

-- ============================================================
-- 2. Create Branch dropdown master table
-- ============================================================
CREATE TABLE IF NOT EXISTS public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  branch_type text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS branch_type text;

-- Copy any existing customer Branch Names into the dropdown list.
INSERT INTO public.branches (name, branch_type)
SELECT DISTINCT ON (btrim(branch_name)) btrim(branch_name), NULLIF(btrim(branch_type), '')
FROM public.customers
WHERE branch_name IS NOT NULL
  AND btrim(branch_name) <> ''
ORDER BY btrim(branch_name), updated_at DESC NULLS LAST
ON CONFLICT (name) DO NOTHING;

-- ============================================================
-- 3. Preserve the Branch/Name/Phone shown in old History rows
-- ============================================================
UPDATE public.call_logs AS logs
SET
  phone_snapshot = COALESCE(logs.phone_snapshot, customers.phone),
  customer_name_snapshot = COALESCE(logs.customer_name_snapshot, customers.customer_name),
  branch_name_snapshot = COALESCE(logs.branch_name_snapshot, customers.branch_name),
  branch_type_snapshot = COALESCE(logs.branch_type_snapshot, customers.branch_type)
FROM public.customers AS customers
WHERE customers.id = logs.customer_id;

-- ============================================================
-- 4. Role helper functions
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_supervisor()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'supervisor')
  );
$$;

-- ============================================================
-- 5. Customer Save permissions
-- ============================================================
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.customers TO authenticated;

DROP POLICY IF EXISTS "public_select_customers" ON public.customers;
DROP POLICY IF EXISTS "authenticated_select_customers" ON public.customers;
CREATE POLICY "authenticated_select_customers" ON public.customers
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "public_insert_customers" ON public.customers;
DROP POLICY IF EXISTS "authenticated_insert_customers" ON public.customers;
CREATE POLICY "authenticated_insert_customers" ON public.customers
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "public_update_customers" ON public.customers;
DROP POLICY IF EXISTS "authenticated_update_customers" ON public.customers;
CREATE POLICY "authenticated_update_customers" ON public.customers
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- ============================================================
-- 6. Call History permissions
-- ============================================================
ALTER TABLE public.call_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.call_logs TO authenticated;

DROP POLICY IF EXISTS "public_select_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "admin_supervisor_select_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "authenticated_select_call_logs" ON public.call_logs;
CREATE POLICY "authenticated_select_call_logs" ON public.call_logs
  FOR SELECT TO authenticated
  USING (public.is_admin_or_supervisor() OR user_id = auth.uid());

DROP POLICY IF EXISTS "public_insert_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "authenticated_insert_call_logs" ON public.call_logs;
CREATE POLICY "authenticated_insert_call_logs" ON public.call_logs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "public_update_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "admin_supervisor_update_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "authenticated_update_call_logs" ON public.call_logs;
CREATE POLICY "authenticated_update_call_logs" ON public.call_logs
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_supervisor() OR user_id = auth.uid())
  WITH CHECK (public.is_admin_or_supervisor() OR user_id = auth.uid());

-- ============================================================
-- 7. Branch dropdown permissions
-- ============================================================
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON public.branches TO authenticated;

DROP POLICY IF EXISTS "authenticated_select_branches" ON public.branches;
CREATE POLICY "authenticated_select_branches" ON public.branches
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "admin_supervisor_insert_branches" ON public.branches;
DROP POLICY IF EXISTS "authenticated_insert_branches" ON public.branches;
CREATE POLICY "admin_supervisor_insert_branches" ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "admin_supervisor_delete_branches" ON public.branches;
DROP POLICY IF EXISTS "authenticated_delete_branches" ON public.branches;
CREATE POLICY "admin_supervisor_delete_branches" ON public.branches
  FOR DELETE TO authenticated
  USING (public.is_admin_or_supervisor());

-- ============================================================
-- 8. Call Type / Call Reason permissions
-- ============================================================
ALTER TABLE public.call_options ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON public.call_options TO authenticated;

DROP POLICY IF EXISTS "public_select_call_options" ON public.call_options;
DROP POLICY IF EXISTS "authenticated_select_call_options" ON public.call_options;
CREATE POLICY "authenticated_select_call_options" ON public.call_options
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "public_insert_call_options" ON public.call_options;
DROP POLICY IF EXISTS "authenticated_insert_call_options" ON public.call_options;
DROP POLICY IF EXISTS "admin_supervisor_insert_call_options" ON public.call_options;
CREATE POLICY "admin_supervisor_insert_call_options" ON public.call_options
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "authenticated_delete_call_options" ON public.call_options;
DROP POLICY IF EXISTS "admin_supervisor_delete_call_options" ON public.call_options;
CREATE POLICY "admin_supervisor_delete_call_options" ON public.call_options
  FOR DELETE TO authenticated
  USING (public.is_admin_or_supervisor());

-- ============================================================
-- 9. Secure delete functions used by the app
-- ============================================================
CREATE OR REPLACE FUNCTION public.delete_call_option(option_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE deleted_count integer;
BEGIN
  IF NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only admins and supervisors can delete dropdown options';
  END IF;
  DELETE FROM public.call_options WHERE id = option_id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_call_logs_in_range(range_start timestamptz, range_end timestamptz)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE deleted_count integer;
BEGIN
  IF NOT public.is_admin_or_supervisor() THEN
    RAISE EXCEPTION 'Only admins and supervisors can delete call reports';
  END IF;
  DELETE FROM public.call_logs
  WHERE created_at >= range_start AND created_at < range_end;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_call_option(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_call_option(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.delete_call_logs_in_range(timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_call_logs_in_range(timestamptz, timestamptz) TO authenticated;

-- Refresh PostgREST schema cache.
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- 10. IMPORTANT: make the actual App login account an admin
-- ============================================================
-- The App login email confirmed for this project is kyawzinaung4105@gmail.com.
UPDATE public.profiles
SET role = 'admin'
WHERE lower(email) = lower('kyawzinaung4105@gmail.com');

-- Verify the account role after running the script.
SELECT email, role
FROM public.profiles
ORDER BY created_at;

-- ============================================================
-- 11. Customer identity uniqueness and durable export pagination
-- ============================================================
-- Customer phone numbers are not identities: allow repeats. Customer Name and
-- Client ID are identities, compared case-insensitively after trimming. Blank
-- values are intentionally excluded from uniqueness.

-- Detect all conflicting identities before creating either unique index. No
-- customer rows are removed or modified by this migration.
DO $$
DECLARE
  name_duplicate_groups bigint;
  name_extra_rows bigint;
  client_duplicate_groups bigint;
  client_extra_rows bigint;
BEGIN
  SELECT count(*), COALESCE(sum(duplicate_count - 1), 0)
    INTO name_duplicate_groups, name_extra_rows
  FROM (
    SELECT count(*) AS duplicate_count
    FROM public.customers
    WHERE NULLIF(btrim(customer_name), '') IS NOT NULL
    GROUP BY lower(btrim(customer_name))
    HAVING count(*) > 1
  ) AS duplicate_names;

  SELECT count(*), COALESCE(sum(duplicate_count - 1), 0)
    INTO client_duplicate_groups, client_extra_rows
  FROM (
    SELECT count(*) AS duplicate_count
    FROM public.customers
    WHERE NULLIF(btrim(client_id), '') IS NOT NULL
    GROUP BY lower(btrim(client_id))
    HAVING count(*) > 1
  ) AS duplicate_client_ids;

  IF name_duplicate_groups > 0 OR client_duplicate_groups > 0 THEN
    RAISE EXCEPTION
      'Cannot create customer identity uniqueness indexes: customer_name has % duplicate normalized value group(s) across % extra row(s); client_id has % duplicate normalized value group(s) across % extra row(s). No customer data was deleted; resolve these duplicates and rerun the migration.',
      name_duplicate_groups, name_extra_rows,
      client_duplicate_groups, client_extra_rows;
  END IF;
END;
$$;

-- Remove legacy single-column uniqueness from phone, name, and client_id. The
-- metadata lookup handles default-generated or custom constraint/index names.
-- Name/client_id are replaced below with normalized, blank-ignoring indexes.
DO $$
DECLARE
  target_column record;
  unique_constraint record;
  unique_index record;
BEGIN
  FOR target_column IN
    SELECT attname, attnum
    FROM pg_attribute
    WHERE attrelid = 'public.customers'::regclass
      AND attnum > 0
      AND NOT attisdropped
      AND attname IN ('phone', 'customer_name', 'client_id')
  LOOP
    FOR unique_constraint IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.customers'::regclass
        AND contype = 'u'
        AND conkey = ARRAY[target_column.attnum]::smallint[]
    LOOP
      EXECUTE format(
        'ALTER TABLE public.customers DROP CONSTRAINT %I',
        unique_constraint.conname
      );
    END LOOP;

    -- Also handle a standalone unique index rather than a table constraint.
    FOR unique_index IN
      SELECT index_namespace.nspname AS schema_name,
             index_class.relname AS index_name
      FROM pg_index AS indexes
      JOIN pg_class AS index_class ON index_class.oid = indexes.indexrelid
      JOIN pg_namespace AS index_namespace ON index_namespace.oid = index_class.relnamespace
      LEFT JOIN pg_constraint AS owning_constraint ON owning_constraint.conindid = indexes.indexrelid
      WHERE indexes.indrelid = 'public.customers'::regclass
        AND indexes.indisunique
        AND indexes.indnkeyatts = 1
        AND indexes.indnatts = 1
        AND indexes.indkey[0] = target_column.attnum
        AND owning_constraint.oid IS NULL
    LOOP
      EXECUTE format(
        'DROP INDEX IF EXISTS %I.%I',
        unique_index.schema_name,
        unique_index.index_name
      );
    END LOOP;
  END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS customers_customer_name_normalized_uidx
  ON public.customers (lower(btrim(customer_name)))
  WHERE NULLIF(btrim(customer_name), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS customers_client_id_normalized_uidx
  ON public.customers (lower(btrim(client_id)))
  WHERE NULLIF(btrim(client_id), '') IS NOT NULL;

-- Export batches need a deterministic composite cursor now that phone is not
-- unique. Existing jobs had a phone cursor while phone uniqueness was enforced;
-- backfill its customer ID to continue those jobs after the same row.
ALTER TABLE public.customer_export_jobs
  ADD COLUMN IF NOT EXISTS last_customer_id uuid;

UPDATE public.customer_export_jobs AS jobs
SET last_customer_id = (
  SELECT customers.id
  FROM public.customers AS customers
  WHERE customers.phone = jobs.last_phone
  ORDER BY customers.id
  LIMIT 1
)
WHERE jobs.last_phone IS NOT NULL
  AND jobs.last_customer_id IS NULL
  AND EXISTS (
    SELECT 1
    FROM public.customers AS customers
    WHERE customers.phone = jobs.last_phone
  );

-- Supports both the stable keyset page ordering and the (phone, id) cursor.
CREATE INDEX IF NOT EXISTS idx_customers_phone_id
  ON public.customers (phone, id);

-- Redefine the durable worker: imports now insert distinct customer records,
-- blank identity fields become NULL, and exports page by the (phone, id) key.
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
  export_last_customer_id uuid;
  export_count integer;
  has_more boolean;
BEGIN
  -- Prevent overlapping cron/browser worker invocations from claiming the same jobs.
  IF NOT pg_try_advisory_xact_lock(842017, 1) THEN
    RETURN;
  END IF;

  -- Process at most one import batch per invocation. Each source row is inserted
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
          NULLIF(btrim(import_row.row_data ->> 'customer_name'), ''),
          NULLIF(btrim(import_row.row_data ->> 'client_id'), ''),
          import_row.row_data ->> 'nrc_no',
          import_row.row_data ->> 'detail_address',
          import_row.row_data ->> 'village',
          import_row.row_data ->> 'branch_name',
          now()
        );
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
      export_last_customer_id := export_job.last_customer_id;
      -- A legacy job whose last customer was deleted has no ID to backfill;
      -- the minimum UUID resumes at any remaining row with that phone.
      IF export_last_phone IS NOT NULL AND export_last_customer_id IS NULL THEN
        export_last_customer_id := '00000000-0000-0000-0000-000000000000'::uuid;
      END IF;
      export_count := 0;

      FOR customer_row IN
        SELECT *
        FROM public.customers
        WHERE export_last_phone IS NULL
           OR (phone, id) > (export_last_phone, export_last_customer_id)
        ORDER BY phone, id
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
        export_last_customer_id := customer_row.id;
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
          SELECT 1
          FROM public.customers
          WHERE (phone, id) > (export_last_phone, export_last_customer_id)
        ) INTO has_more;

        UPDATE public.customer_export_jobs
        SET exported_rows = export_cursor,
            total_rows = GREATEST(total_rows, export_cursor),
            last_phone = export_last_phone,
            last_customer_id = export_last_customer_id,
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
