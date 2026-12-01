import { createClient } from '@supabase/supabase-js';

// VITE_* values are public frontend configuration. The fallback keeps the
// deployed app bootable when the hosting project has not copied .env yet.
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || 'https://zmnlwgppdjcmttcpvage.supabase.co';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inptbmx3Z3BwZGpjbXR0Y3B2YWdlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwOTY0MDYsImV4cCI6MjExMTY3MjQwNn0.g7lWjM3abDW-OkPYNwiP-UWyCqC8jgm5f-fHyWrqEJI';

export const supabase = createClient(
  supabaseUrl,
  supabaseAnonKey
);

export type AppRole = 'admin' | 'supervisor' | 'user';

export interface Profile {
  id: string;
  email: string;
  role: AppRole;
  created_at: string;
}

export interface Customer {
  id: string;
  phone: string;
  customer_name: string | null;
  client_id: string | null;
  nrc_no: string | null;
  detail_address: string | null;
  village: string | null;
  branch_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallLog {
  id: string;
  customer_id: string;
  call_type: string;
  call_reason: string;
  remark: string | null;
  creator_name: string | null;
  created_at: string;
}

export interface CallOption {
  id: string;
  category: 'call_type' | 'call_reason';
  label: string;
}
