-- Client IDs are labels and may be shared by multiple customers.
-- Remove the normalized unique index and any legacy single-column uniqueness
-- from client_id. This migration does not modify or delete customer records.
DROP INDEX IF EXISTS public.customers_client_id_normalized_uidx;

DO $$
DECLARE
  client_column smallint;
  unique_constraint record;
  unique_index record;
BEGIN
  SELECT attnum::smallint
    INTO client_column
  FROM pg_attribute
  WHERE attrelid = 'public.customers'::regclass
    AND attname = 'client_id'
    AND attnum > 0
    AND NOT attisdropped;

  IF client_column IS NULL THEN
    RETURN;
  END IF;

  FOR unique_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.customers'::regclass
      AND contype = 'u'
      AND conkey = ARRAY[client_column]::smallint[]
  LOOP
    EXECUTE format(
      'ALTER TABLE public.customers DROP CONSTRAINT %I',
      unique_constraint.conname
    );
  END LOOP;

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
      AND indexes.indkey[0] = client_column
      AND owning_constraint.oid IS NULL
  LOOP
    EXECUTE format(
      'DROP INDEX IF EXISTS %I.%I',
      unique_index.schema_name,
      unique_index.index_name
    );
  END LOOP;
END;
$$;
