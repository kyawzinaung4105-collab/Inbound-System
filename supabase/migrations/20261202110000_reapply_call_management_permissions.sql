-- Re-apply the permissions used by the Call Report cleanup and dropdown management UI.
-- Run migrations in order after the roles migration has created public.is_admin_or_supervisor().

-- Call Report cleanup: admins and supervisors can delete call logs only.
REVOKE DELETE ON TABLE public.call_logs FROM PUBLIC, anon;
GRANT DELETE ON TABLE public.call_logs TO authenticated;

DROP POLICY IF EXISTS "authenticated_delete_call_logs" ON public.call_logs;
DROP POLICY IF EXISTS "admin_supervisor_delete_call_logs" ON public.call_logs;
CREATE POLICY "admin_supervisor_delete_call_logs" ON public.call_logs
  FOR DELETE TO authenticated
  USING (public.is_admin_or_supervisor());

-- Dropdown management: admins and supervisors can add or remove options.
REVOKE INSERT, DELETE ON TABLE public.call_options FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.call_options TO authenticated;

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
