-- Branch Management is the source of truth for customer Branch Type values.
GRANT UPDATE ON public.branches TO authenticated;

DROP POLICY IF EXISTS "admin_supervisor_update_branches" ON public.branches;
CREATE POLICY "admin_supervisor_update_branches" ON public.branches
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_supervisor())
  WITH CHECK (public.is_admin_or_supervisor());

-- Ignore any Branch Type supplied by a customer form/import. Resolve it from
-- the managed Branch Name instead; unmatched names have no managed type yet.
CREATE OR REPLACE FUNCTION public.set_customer_branch_type_from_branch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  managed_branch_type text;
BEGIN
  IF NEW.branch_name IS NULL OR btrim(NEW.branch_name) = '' THEN
    NEW.branch_type := NULL;
    RETURN NEW;
  END IF;

  SELECT branches.branch_type
    INTO managed_branch_type
  FROM public.branches AS branches
  WHERE lower(btrim(branches.name)) = lower(btrim(NEW.branch_name))
  ORDER BY CASE WHEN branches.name = btrim(NEW.branch_name) THEN 0 ELSE 1 END,
           branches.created_at,
           branches.id
  LIMIT 1;

  NEW.branch_type := managed_branch_type;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS customers_branch_type_from_branch ON public.customers;
CREATE TRIGGER customers_branch_type_from_branch
  BEFORE INSERT OR UPDATE OF branch_name, branch_type ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_customer_branch_type_from_branch();

-- On mapping changes, refresh all existing customer rows with that Branch Name.
CREATE OR REPLACE FUNCTION public.sync_customers_after_branch_type_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  affected_branch_name text;
  next_branch_type text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    affected_branch_name := OLD.name;
    next_branch_type := NULL;
  ELSE
    affected_branch_name := NEW.name;
    next_branch_type := NEW.branch_type;
  END IF;

  UPDATE public.customers AS customers
  SET branch_type = next_branch_type
  WHERE lower(btrim(coalesce(customers.branch_name, ''))) = lower(btrim(affected_branch_name))
    AND customers.branch_type IS DISTINCT FROM next_branch_type;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS branches_sync_customers_after_insert ON public.branches;
CREATE TRIGGER branches_sync_customers_after_insert
  AFTER INSERT ON public.branches
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_customers_after_branch_type_change();

DROP TRIGGER IF EXISTS branches_sync_customers_after_type_update ON public.branches;
CREATE TRIGGER branches_sync_customers_after_type_update
  AFTER UPDATE OF branch_type ON public.branches
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_customers_after_branch_type_change();

DROP TRIGGER IF EXISTS branches_sync_customers_after_delete ON public.branches;
CREATE TRIGGER branches_sync_customers_after_delete
  AFTER DELETE ON public.branches
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_customers_after_branch_type_change();

-- Backfill customer rows that already have a matching managed Branch Name.
UPDATE public.customers AS customers
SET branch_type = (
  SELECT branches.branch_type
  FROM public.branches AS branches
  WHERE lower(btrim(branches.name)) = lower(btrim(customers.branch_name))
  ORDER BY CASE WHEN branches.name = btrim(customers.branch_name) THEN 0 ELSE 1 END,
           branches.created_at,
           branches.id
  LIMIT 1
)
WHERE customers.branch_name IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM public.branches AS branches
    WHERE lower(btrim(branches.name)) = lower(btrim(customers.branch_name))
  );
