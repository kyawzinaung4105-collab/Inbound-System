-- Store Old/New classification per call record and allow signed-in staff to review/edit call history.
ALTER TABLE public.call_logs
  ADD COLUMN IF NOT EXISTS customer_type text;

-- Backfill historical records: the first recorded call for a customer is New; later calls are Old.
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

-- Every authenticated staff role can see today's call history.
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

DROP POLICY IF EXISTS "admin_supervisor_select_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "authenticated_select_call_logs" ON public.call_logs;
CREATE POLICY "authenticated_select_call_logs" ON public.call_logs
  FOR SELECT TO authenticated
  USING (public.is_admin_or_supervisor() OR public.is_today_in_yangon(created_at));

-- Every authenticated staff role can edit the call-record fields shown in history.
DROP POLICY IF EXISTS "authenticated_update_call_logs" ON public.call_logs;
CREATE POLICY "authenticated_update_call_logs" ON public.call_logs
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_supervisor() OR public.is_today_in_yangon(created_at))
  WITH CHECK (public.is_admin_or_supervisor() OR public.is_today_in_yangon(created_at));

GRANT SELECT, UPDATE ON public.call_logs TO authenticated;
