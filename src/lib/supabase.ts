import { createClient } from '@supabase/supabase-js';

// In production, always route Supabase Auth/Data API requests through the
// same-origin Vercel proxy.  Do not let a production VITE_SUPABASE_URL
// override this: some networks block the Supabase hostname while allowing the
// deployed application hostname.  VITE_SUPABASE_URL remains useful locally.
const supabaseUrl =
  import.meta.env.PROD && typeof window !== 'undefined'
    ? `${window.location.origin}/api/supabase`
    : import.meta.env.VITE_SUPABASE_URL || 'https://prfxjqesysimwupllxrp.supabase.co';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_wOBkACcOo-cpL9PElW_oBg_OKzJLWWL';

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
  branch_type: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallLog {
  id: string;
  customer_id: string;
  user_id: string | null;
  call_type: string;
  call_reason: string;
  customer_type: 'Old' | 'New';
  remark: string | null;
  creator_name: string | null;
  phone_snapshot: string | null;
  customer_name_snapshot: string | null;
  branch_name_snapshot: string | null;
  branch_type_snapshot: string | null;
  created_at: string;
}

export interface CallOption {
  id: string;
  category: 'call_type' | 'call_reason';
  label: string;
}
