-- Role-based access for the inbound call system.
DO $$
BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'supervisor', 'user');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.app_role NOT NULL DEFAULT 'user',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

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

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email)
  VALUES (new.id, new.email)
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

INSERT INTO public.profiles (id, email)
SELECT id, email FROM auth.users
ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;

DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_update_admin" ON public.profiles;
CREATE POLICY "profiles_update_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Calls may be entered by every signed-in staff member.
DROP POLICY IF EXISTS "public_select_customers" ON public.customers;
CREATE POLICY "authenticated_select_customers" ON public.customers
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "public_insert_customers" ON public.customers;
CREATE POLICY "authenticated_insert_customers" ON public.customers
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "public_update_customers" ON public.customers;
CREATE POLICY "authenticated_update_customers" ON public.customers
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_select_call_logs" ON public.call_logs;
CREATE POLICY "admin_supervisor_select_call_logs" ON public.call_logs
  FOR SELECT TO authenticated USING (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "public_insert_call_logs" ON public.call_logs;
CREATE POLICY "authenticated_insert_call_logs" ON public.call_logs
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "public_select_call_options" ON public.call_options;
CREATE POLICY "authenticated_select_call_options" ON public.call_options
  FOR SELECT TO authenticated USING (true);

-- Set the first Main Admin after creating the account in Supabase Auth.
-- Replace the email only if the initial administrator changes:
UPDATE public.profiles
SET role = 'admin'
WHERE lower(email) = lower('kyawzinaung4105@gmail.com');
