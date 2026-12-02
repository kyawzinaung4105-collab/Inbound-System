-- Allow only admins and supervisors to maintain the editable dropdown values.
GRANT SELECT, INSERT, DELETE ON TABLE public.call_options TO authenticated;

DROP POLICY IF EXISTS "authenticated_insert_call_options" ON public.call_options;
CREATE POLICY "admin_supervisor_insert_call_options" ON public.call_options
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "authenticated_delete_call_options" ON public.call_options;
CREATE POLICY "admin_supervisor_delete_call_options" ON public.call_options
  FOR DELETE TO authenticated
  USING (public.is_admin_or_supervisor());
