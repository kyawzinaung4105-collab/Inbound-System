/*
# Create inbound call system tables

1. New Tables
- `customers`: one row per phone number (caller master data)
  - `id` (uuid, primary key)
  - `phone` (text, unique, not null) — customer phone number used for lookup
  - `customer_name` (text)
  - `client_id` (text)
  - `nrc_no` (text)
  - `detail_address` (text)
  - `village` (text)
  - `branch_name` (text)
  - `created_at`, `updated_at` (timestamps)
- `call_logs`: one row per inbound call
  - `id` (uuid, primary key)
  - `customer_id` (uuid, references customers, on delete cascade)
  - `call_type` (text, not null)
  - `call_reason` (text, not null)
  - `remark` (text)
  - `creator_name` (text)
  - `created_at` (timestamp)
- `call_options`: editable dropdown values for Call Type and Call Reason
  - `id` (uuid, primary key)
  - `category` (text, 'call_type' | 'call_reason')
  - `label` (text, not null)
  - `created_at` (timestamp)
  - unique(category, label)
2. Security
- Single-tenant, no sign-in: RLS enabled, policies allow anon + authenticated CRUD.
- Grants: SELECT/INSERT/UPDATE/DELETE on all three tables to anon, authenticated.
- Seed default Call Type and Call Reason options.
*/

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text UNIQUE NOT NULL,
  customer_name text,
  client_id text,
  nrc_no text,
  detail_address text,
  village text,
  branch_name text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS call_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  call_type text NOT NULL,
  call_reason text NOT NULL,
  remark text,
  creator_name text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS call_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('call_type', 'call_reason')),
  label text NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE (category, label)
);

CREATE INDEX IF NOT EXISTS idx_call_logs_customer ON call_logs(customer_id);
CREATE INDEX IF NOT EXISTS idx_call_logs_created ON call_logs(created_at DESC);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_options ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON customers TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON call_logs TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON call_options TO anon, authenticated;

DROP POLICY IF EXISTS "public_select_customers" ON customers;
CREATE POLICY "public_select_customers" ON customers FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_insert_customers" ON customers;
CREATE POLICY "public_insert_customers" ON customers FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "public_update_customers" ON customers;
CREATE POLICY "public_update_customers" ON customers FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_select_call_logs" ON call_logs;
CREATE POLICY "public_select_call_logs" ON call_logs FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_insert_call_logs" ON call_logs;
CREATE POLICY "public_insert_call_logs" ON call_logs FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "public_select_call_options" ON call_options;
CREATE POLICY "public_select_call_options" ON call_options FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_insert_call_options" ON call_options;
CREATE POLICY "public_insert_call_options" ON call_options FOR INSERT
TO anon, authenticated WITH CHECK (true);

INSERT INTO call_options (category, label) VALUES
  ('call_type', 'Complaint'),
  ('call_type', 'Inquiry'),
  ('call_type', 'Service Request'),
  ('call_reason', 'Billing Issue'),
  ('call_reason', 'Product Question'),
  ('call_reason', 'Technical Support')
ON CONFLICT (category, label) DO NOTHING;