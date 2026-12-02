-- Call report cleanup is restricted to admins and supervisors.
-- Deleting call logs does not delete customers because customers are retained as the master database.
DROP POLICY IF EXISTS "authenticated_delete_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "admin_supervisor_delete_call_logs" ON public.call_logs;

CREATE POLICY "admin_supervisor_delete_call_logs" ON public.call_logs
  FOR DELETE TO authenticated
  USING (public.is_admin_or_supervisor());

GRANT DELETE ON TABLE public.call_logs TO authenticated;
