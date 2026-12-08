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
