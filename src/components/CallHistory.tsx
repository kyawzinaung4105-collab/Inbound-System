import { useEffect, useState } from 'react';
import { ArrowLeft, Pencil, X } from 'lucide-react';
import { supabase, type CallOption } from '@/lib/supabase';

interface CustomerSummary {
  phone: string;
  customer_name: string | null;
}

interface HistoryRecord {
  id: string;
  customer_id: string;
  created_at: string;
  call_type: string;
  call_reason: string;
  customer_type: 'Old' | 'New';
  remark: string | null;
  creator_name: string | null;
  customers: CustomerSummary | CustomerSummary[] | null;
}

interface EditValues {
  call_type: string;
  call_reason: string;
  customer_type: 'Old' | 'New';
  remark: string;
  creator_name: string;
}

const selectCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500';
const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500';
const labelCls = 'mb-1.5 block text-sm font-medium text-slate-700';

function localDayRange() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Yangon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? '';
  const start = new Date(`${part('year')}-${part('month')}-${part('day')}T00:00:00+06:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

function getCustomer(record: HistoryRecord): CustomerSummary | null {
  return Array.isArray(record.customers) ? record.customers[0] ?? null : record.customers;
}

export default function CallHistory({
  onBack,
  callTypes,
  callReasons,
}: {
  onBack: () => void;
  callTypes: CallOption[];
  callReasons: CallOption[];
}) {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<HistoryRecord | null>(null);
  const [editValues, setEditValues] = useState<EditValues>({
    call_type: '',
    call_reason: '',
    customer_type: 'New',
    remark: '',
    creator_name: '',
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function loadTodayHistory() {
    setLoading(true);
    setError(null);
    const { start, end } = localDayRange();
    const { data, error: queryError } = await supabase
      .from('call_logs')
      .select('id, customer_id, created_at, call_type, call_reason, customer_type, remark, creator_name, customers(phone, customer_name)')
      .gte('created_at', start)
      .lt('created_at', end)
      .order('created_at', { ascending: false });

    if (queryError) {
      setError('Could not load today’s history. Make sure the latest Supabase migration has been applied.');
      setRecords([]);
    } else {
      setRecords((data ?? []) as unknown as HistoryRecord[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadTodayHistory();
  }, []);

  function startEditing(record: HistoryRecord) {
    setMessage(null);
    setEditing(record);
    setEditValues({
      call_type: record.call_type,
      call_reason: record.call_reason,
      customer_type: record.customer_type === 'Old' ? 'Old' : 'New',
      remark: record.remark ?? '',
      creator_name: record.creator_name ?? '',
    });
  }

  async function saveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    setMessage(null);
    const { error: updateError } = await supabase
      .from('call_logs')
      .update({
        call_type: editValues.call_type,
        call_reason: editValues.call_reason,
        customer_type: editValues.customer_type,
        remark: editValues.remark.trim() || null,
        creator_name: editValues.creator_name.trim() || null,
      })
      .eq('id', editing.id);
    setSaving(false);

    if (updateError) {
      setMessage('Could not update this record. Check the Supabase migration and permissions.');
      return;
    }

    setEditing(null);
    setMessage('Record updated.');
    await loadTodayHistory();
  }

  const customerTypeLabel = (value: string) => value === 'Old' ? 'Old' : 'New';

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back to call entry">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="flex-1">
          <h2 className="text-base font-semibold text-slate-900">Today’s Call History</h2>
          <p className="text-sm text-slate-500">Records made today, based on Myanmar time.</p>
        </div>
        <button type="button" onClick={() => void loadTodayHistory()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Refresh
        </button>
      </div>

      {message && <p className="mb-4 rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-800">{message}</p>}
      {error && <p className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

      {editing && (
        <form onSubmit={(event) => void saveEdit(event)} className="mb-6 rounded-xl border border-teal-200 bg-teal-50/50 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Edit call record</h3>
            <button type="button" onClick={() => setEditing(null)} className="rounded p-1 text-slate-500 hover:bg-white" aria-label="Cancel editing">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Call Type</label>
              <select required className={selectCls} value={editValues.call_type} onChange={(event) => setEditValues((current) => ({ ...current, call_type: event.target.value }))}>
                {!callTypes.some((option) => option.label === editValues.call_type) && <option value={editValues.call_type}>{editValues.call_type}</option>}
                {callTypes.map((option) => <option key={option.id} value={option.label}>{option.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Call Reason</label>
              <select required className={selectCls} value={editValues.call_reason} onChange={(event) => setEditValues((current) => ({ ...current, call_reason: event.target.value }))}>
                {!callReasons.some((option) => option.label === editValues.call_reason) && <option value={editValues.call_reason}>{editValues.call_reason}</option>}
                {callReasons.map((option) => <option key={option.id} value={option.label}>{option.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Customer Type</label>
              <select className={selectCls} value={editValues.customer_type} onChange={(event) => setEditValues((current) => ({ ...current, customer_type: event.target.value as 'Old' | 'New' }))}>
                <option value="Old">Old</option>
                <option value="New">New</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Creator Name</label>
              <input className={inputCls} value={editValues.creator_name} onChange={(event) => setEditValues((current) => ({ ...current, creator_name: event.target.value }))} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Remark</label>
              <textarea className={inputCls + ' min-h-20 resize-y'} value={editValues.remark} onChange={(event) => setEditValues((current) => ({ ...current, remark: event.target.value }))} />
            </div>
          </div>
          <div className="mt-4 flex gap-3">
            <button type="submit" disabled={saving} className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-slate-500">Loading today’s records...</p>
      ) : records.length === 0 && !error ? (
        <p className="py-8 text-center text-sm text-slate-500">No calls have been recorded today.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-[980px] w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Customer Type</th>
                <th className="px-4 py-3">Call Type</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Creator</th>
                <th className="px-4 py-3">Remark</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record) => {
                const customer = getCustomer(record);
                return (
                  <tr key={record.id} className="align-top text-slate-700">
                    <td className="whitespace-nowrap px-4 py-3">{new Date(record.created_at).toLocaleTimeString()}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.phone ?? '—'}</td>
                    <td className="px-4 py-3">{customer?.customer_name || '—'}</td>
                    <td className="px-4 py-3">{customerTypeLabel(record.customer_type)}</td>
                    <td className="px-4 py-3">{record.call_type}</td>
                    <td className="px-4 py-3">{record.call_reason}</td>
                    <td className="px-4 py-3">{record.creator_name || '—'}</td>
                    <td className="max-w-xs whitespace-pre-wrap px-4 py-3">{record.remark || '—'}</td>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => startEditing(record)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
