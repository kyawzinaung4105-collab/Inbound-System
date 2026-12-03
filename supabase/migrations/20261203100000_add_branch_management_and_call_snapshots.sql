-- Branch master data and call-history snapshots.
-- Customer rows remain de-duplicated by canonical phone; call logs retain the
-- customer values that were true at the time of each call.

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS branch_name text,
  ADD COLUMN IF NOT EXISTS branch_type text;

CREATE TABLE IF NOT EXISTS public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  branch_type text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (name)
);

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS branch_type text;

INSERT INTO public.branches (name, branch_type)
SELECT DISTINCT ON (btrim(branch_name)) btrim(branch_name), NULLIF(btrim(branch_type), '')
FROM public.customers
WHERE branch_name IS NOT NULL AND btrim(branch_name) <> ''
ORDER BY btrim(branch_name), updated_at DESC NULLS LAST
ON CONFLICT (name) DO NOTHING;

ALTER TABLE public.call_logs
  ADD COLUMN IF NOT EXISTS phone_snapshot text,
  ADD COLUMN IF NOT EXISTS customer_name_snapshot text,
  ADD COLUMN IF NOT EXISTS branch_name_snapshot text,
  ADD COLUMN IF NOT EXISTS branch_type_snapshot text;

UPDATE public.call_logs AS logs
SET
  phone_snapshot = COALESCE(logs.phone_snapshot, customers.phone),
  customer_name_snapshot = COALESCE(logs.customer_name_snapshot, customers.customer_name),
  branch_name_snapshot = COALESCE(logs.branch_name_snapshot, customers.branch_name),
  branch_type_snapshot = COALESCE(logs.branch_type_snapshot, customers.branch_type)
FROM public.customers AS customers
WHERE customers.id = logs.customer_id;

-- Canonical format is the 9-digit Myanmar mobile subscriber number, e.g. 979556238.
-- Keep this migration deployable with legacy data by validating only new writes.
ALTER TABLE public.customers DROP CONSTRAINT IF EXISTS customers_phone_myanmar_format;
UPDATE public.customers
SET phone = substring(phone FROM 2)
WHERE phone ~ '^09[2-9][0-9]{7,8}$';

UPDATE public.call_logs
SET phone_snapshot = substring(phone_snapshot FROM 2)
WHERE phone_snapshot ~ '^09[2-9][0-9]{7,8}$';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'customers_phone_canonical_myanmar_format'
      AND conrelid = 'public.customers'::regclass
  ) THEN
    ALTER TABLE public.customers
      ADD CONSTRAINT customers_phone_canonical_myanmar_format
      CHECK (phone ~ '^9[2-9][0-9]{6,8}$')
      NOT VALID;
  END IF;
END $$;

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON public.branches TO authenticated;

DROP POLICY IF EXISTS "authenticated_select_branches" ON public.branches;
CREATE POLICY "authenticated_select_branches" ON public.branches
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "admin_supervisor_insert_branches" ON public.branches;
CREATE POLICY "admin_supervisor_insert_branches" ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "admin_supervisor_delete_branches" ON public.branches;
CREATE POLICY "admin_supervisor_delete_branches" ON public.branches
  FOR DELETE TO authenticated
  USING (public.is_admin_or_supervisor());

GRANT SELECT, INSERT, UPDATE ON public.call_logs TO authenticated;
