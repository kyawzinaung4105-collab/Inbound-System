-- Store Old/New classification per call record and keep signed-in call ownership.
ALTER TABLE public.call_logs
  ADD COLUMN IF NOT EXISTS customer_type text;

-- Backfill historical customer type: the first call per customer is New; later calls are Old.
WITH ranked_calls AS (
  SELECT
    id,
    row_number() OVER (PARTITION BY customer_id ORDER BY created_at ASC, id ASC) AS call_number
  FROM public.call_logs
)
UPDATE public.call_logs AS logs
SET customer_type = CASE WHEN ranked_calls.call_number = 1 THEN 'New' ELSE 'Old' END
FROM ranked_calls
WHERE logs.id = ranked_calls.id
  AND logs.customer_type IS NULL;

ALTER TABLE public.call_logs
  ALTER COLUMN customer_type SET DEFAULT 'New',
  ALTER COLUMN customer_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'call_logs_customer_type_check'
      AND conrelid = 'public.call_logs'::regclass
  ) THEN
    ALTER TABLE public.call_logs
      ADD CONSTRAINT call_logs_customer_type_check
      CHECK (customer_type IN ('Old', 'New'));
  END IF;
END $$;

-- Ownership must use an immutable account ID, not the editable creator_name label.
-- Legacy rows are intentionally not guessed from creator_name; unassigned rows remain visible to admins/supervisors.
ALTER TABLE public.call_logs
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.call_logs
  ALTER COLUMN user_id SET DEFAULT auth.uid();

CREATE INDEX IF NOT EXISTS idx_call_logs_user_id_created_at
  ON public.call_logs (user_id, created_at DESC);

-- Keep the Yangon-day helper available for other database-side date checks.
CREATE OR REPLACE FUNCTION public.is_today_in_yangon(record_time timestamptz)
RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT record_time >= (
    date_trunc('day', timezone('Asia/Yangon', now())) AT TIME ZONE 'Asia/Yangon'
  )
  AND record_time < (
    (date_trunc('day', timezone('Asia/Yangon', now())) + interval '1 day') AT TIME ZONE 'Asia/Yangon'
  );
$$;

-- Admins and supervisors can read all rows; regular users can read only rows owned by their account.
-- Drop legacy permissive policies first because PostgreSQL combines permissive policies with OR.
DROP POLICY IF EXISTS "public_select_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "admin_supervisor_select_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "authenticated_select_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "public_insert_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "authenticated_insert_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "public_update_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "admin_supervisor_update_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "authenticated_update_call_logs" ON public.call_logs;

CREATE POLICY "authenticated_select_call_logs" ON public.call_logs
  FOR SELECT TO authenticated
  USING (public.is_admin_or_supervisor() OR user_id = (SELECT auth.uid()));

CREATE POLICY "authenticated_insert_call_logs" ON public.call_logs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "authenticated_update_call_logs" ON public.call_logs
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_supervisor() OR user_id = (SELECT auth.uid()))
  WITH CHECK (public.is_admin_or_supervisor() OR user_id = (SELECT auth.uid()));

-- The app uses signed-in accounts; anonymous access and deletion are not part of this permission model.
REVOKE ALL PRIVILEGES ON TABLE public.call_logs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.call_logs TO authenticated;
REVOKE DELETE ON TABLE public.call_logs FROM authenticated;
