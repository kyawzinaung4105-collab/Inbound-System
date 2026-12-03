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
  phone text UNIQUE NOT NULL,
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
