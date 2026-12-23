import { supabase } from '@/lib/supabase';

export interface CustomerSummary {
  phone: string;
  customer_name: string | null;
  phone_snapshot?: string | null;
  customer_name_snapshot?: string | null;
  branch_name_snapshot?: string | null;
  branch_type_snapshot?: string | null;
  client_id?: string | null;
  nrc_no?: string | null;
  detail_address?: string | null;
  branch_name?: string | null;
  branch_type?: string | null;
  village?: string | null;
}

export interface CallLogRow {
  id: string;
  customer_id: string;
  created_at: string;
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
  customers: CustomerSummary | CustomerSummary[] | null;
}

export interface CallOwnerOption {
  key: string;
  label: string;
}

export function getCallOwnerKey(record: Pick<CallLogRow, 'user_id' | 'creator_name'>): string {
  return record.user_id ? `user:${record.user_id}` : `legacy:${record.creator_name?.trim() || 'Unknown user'}`;
}

export function getCallOwnerOptions(records: CallLogRow[]): CallOwnerOption[] {
  const owners = new Map<string, string>();
  for (const record of records) {
    const key = getCallOwnerKey(record);
    if (!owners.has(key)) owners.set(key, record.creator_name?.trim() || 'Unknown user');
  }

  const labelCounts = new Map<string, number>();
  for (const label of owners.values()) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);

  return [...owners].map(([key, label]) => ({
    key,
    label: (labelCounts.get(label) ?? 0) > 1 ? `${label} · ${key.slice(-6)}` : label,
  })).sort((a, b) => a.label.localeCompare(b.label));
}

const callLogSelection = 'id, customer_id, created_at, user_id, call_type, call_reason, customer_type, remark, creator_name, phone_snapshot, customer_name_snapshot, branch_name_snapshot, branch_type_snapshot, customers(phone, customer_name, client_id, nrc_no, detail_address, branch_name, branch_type, village)';
const pageSize = 1000;

export async function fetchPhoneCallHistory(phone: string) {
  const { data, error } = await supabase.rpc('get_phone_call_history', { p_phone: phone });
  if (error) return { data: null, error };

  const rows = (data ?? []) as unknown as Array<Omit<CallLogRow, 'customers'> & {
    client_id: string | null;
    customer_name: string | null;
  }>;

  return {
    data: rows.map((row) => ({
      ...row,
      customers: {
        phone: row.phone_snapshot ?? phone,
        customer_name: row.customer_name,
        client_id: row.client_id,
      },
    })) as unknown as CallLogRow[],
    error: null,
  };
}

export async function getLatestCallTimestamp(userId?: string) {
  let query = supabase
    .from('call_logs')
    .select('created_at')
    .order('created_at', { ascending: false })
    .limit(1);

  if (userId) query = query.eq('user_id', userId);
  return query.maybeSingle();
}

export async function fetchCallLogsInRange(start: string, end: string, userId?: string) {
  const rows: CallLogRow[] = [];
  let offset = 0;

  while (true) {
    let query = supabase
      .from('call_logs')
      .select(callLogSelection)
      .gte('created_at', start)
      .lt('created_at', end)
      .order('created_at', { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (userId) query = query.eq('user_id', userId);
    const { data, error } = await query;
    if (error) return { data: null, error };

    const page = (data ?? []) as unknown as CallLogRow[];
    rows.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }

  return { data: rows, error: null };
}
