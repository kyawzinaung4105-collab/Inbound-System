import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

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
