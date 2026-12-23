-- Allow every authenticated staff account to see the call history for the
-- phone number they are currently handling, without widening direct table
-- access to all call_logs rows.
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
    COALESCE(logs.customer_name_snapshot, customers.customer_name)
  FROM public.call_logs AS logs
  LEFT JOIN public.customers AS customers ON customers.id = logs.customer_id
  WHERE auth.uid() IS NOT NULL
    AND p_phone ~ '^9[2-9][0-9]{6,8}$'
    AND (
      logs.phone_snapshot = p_phone
      OR (logs.phone_snapshot IS NULL AND customers.phone = p_phone)
    )
  ORDER BY logs.created_at DESC
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.get_phone_call_history(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_phone_call_history(text) TO authenticated;
