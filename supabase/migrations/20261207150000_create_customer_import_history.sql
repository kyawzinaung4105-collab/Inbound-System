CREATE TABLE IF NOT EXISTS public.customer_import_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name text NOT NULL,
  total_rows integer NOT NULL CHECK (total_rows >= 0),
  imported_rows integer NOT NULL DEFAULT 0 CHECK (imported_rows >= 0 AND imported_rows <= total_rows),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  error_message text,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_customer_import_history_created_at
  ON public.customer_import_history (created_at DESC);

ALTER TABLE public.customer_import_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_import_history TO authenticated;

DROP POLICY IF EXISTS "admin_supervisor_select_customer_import_history" ON public.customer_import_history;
CREATE POLICY "admin_supervisor_select_customer_import_history"
  ON public.customer_import_history
  FOR SELECT TO authenticated
  USING (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "admin_supervisor_insert_customer_import_history" ON public.customer_import_history;
CREATE POLICY "admin_supervisor_insert_customer_import_history"
  ON public.customer_import_history
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_supervisor() AND user_id = auth.uid());

DROP POLICY IF EXISTS "admin_supervisor_update_customer_import_history" ON public.customer_import_history;
CREATE POLICY "admin_supervisor_update_customer_import_history"
  ON public.customer_import_history
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_supervisor())
  WITH CHECK (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "admin_supervisor_delete_customer_import_history" ON public.customer_import_history;
CREATE POLICY "admin_supervisor_delete_customer_import_history"
  ON public.customer_import_history
  FOR DELETE TO authenticated
  USING (public.is_admin_or_supervisor());
