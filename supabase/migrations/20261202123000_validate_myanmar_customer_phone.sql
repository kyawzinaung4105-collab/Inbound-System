-- Keep customer phone numbers in the canonical Myanmar local mobile format.
-- The constraint is NOT VALID so existing legacy rows are not blocked during
-- deployment; all new inserts and updates are still checked immediately.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'customers_phone_myanmar_format'
      AND conrelid = 'public.customers'::regclass
  ) THEN
    ALTER TABLE public.customers
      ADD CONSTRAINT customers_phone_myanmar_format
      CHECK (phone ~ '^(09[2-9][0-9]{7,8}|01[0-9]{7,8})$')
      NOT VALID;
  END IF;
END $$;
