import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type ImportHistoryRecord = {
  id: string;
  file_name: string;
  total_rows: number;
  staged_rows: number;
  imported_rows: number;
  status: 'running' | 'completed' | 'failed';
  error_message: string | null;
  user_email: string | null;
  created_at: string;
  completed_at: string | null;
};

function displayTimestamp(value: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Yangon',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function statusLabel(status: ImportHistoryRecord['status']) {
  if (status === 'completed') return 'Completed';
  if (status === 'failed') return 'Failed';
  return 'In progress';
}

export default function CustomerImportHistory({ onBack }: { onBack: () => void }) {
  const [records, setRecords] = useState<ImportHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: queryError } = await supabase
      .from('customer_import_history')
      .select('id, file_name, total_rows, staged_rows, imported_rows, status, error_message, user_email, created_at, completed_at')
      .order('created_at', { ascending: false });

    if (queryError) {
      setRecords([]);
      setError(`Could not load import history. Apply the latest Supabase migration and check database permissions. ${queryError.message}`);
    } else {
      setRecords((data ?? []) as ImportHistoryRecord[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function deleteRecord(record: ImportHistoryRecord) {
    if (record.status === 'running') {
      setError('An import that is still in progress cannot be deleted yet.');
      return;
    }
    if (!window.confirm(`Delete the import history for “${record.file_name}”? This does not delete or change customer records.`)) return;

    setDeletingId(record.id);
    setError(null);
    setMessage(null);
    const { error: deleteError } = await supabase
      .from('customer_import_history')
      .delete()
      .eq('id', record.id);
    setDeletingId(null);
    if (deleteError) {
      setError(`Could not delete this import history. ${deleteError.message}`);
      return;
    }
    setRecords((current) => current.filter((item) => item.id !== record.id));
    setMessage('Import history deleted. Customer records were not changed.');
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div className="min-w-0 flex-1"><h2 className="text-base font-semibold text-slate-900">Customer Import History</h2><p className="text-sm text-slate-500">Review previous Excel imports. Deleting a history entry does not delete customer records.</p></div>
        <button type="button" onClick={() => void loadHistory()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
      </div>
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{message}</div>}
      {loading ? <p className="py-10 text-center text-sm text-slate-500">Loading import history…</p> : records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-5 py-12 text-center text-sm text-slate-500">No customer imports have been recorded yet.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-3">File / imported by</th><th className="px-4 py-3">Rows</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Started (Yangon)</th><th className="px-4 py-3">Finished</th><th className="px-4 py-3 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record) => (
                <tr key={record.id} className="align-top">
                  <td className="px-4 py-3"><p className="max-w-xs break-all font-semibold text-slate-800">{record.file_name}</p><p className="mt-1 text-xs text-slate-500">{record.user_email || 'Unknown user'}</p>{record.error_message && <p className="mt-2 max-w-md text-xs text-rose-700">{record.error_message}</p>}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{record.status === 'running' && record.staged_rows < record.total_rows ? `Saving ${record.staged_rows.toLocaleString()} / ${record.total_rows.toLocaleString()}` : `${record.imported_rows.toLocaleString()} / ${record.total_rows.toLocaleString()}`}</td>
                  <td className="whitespace-nowrap px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${record.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : record.status === 'failed' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{statusLabel(record.status)}</span></td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{displayTimestamp(record.created_at)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{displayTimestamp(record.completed_at)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right"><button type="button" onClick={() => void deleteRecord(record)} disabled={record.status === 'running' || deletingId === record.id} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50" title={record.status === 'running' ? 'Cannot delete an active import' : 'Delete history entry'}><Trash2 className="h-3.5 w-3.5" />{deletingId === record.id ? 'Deleting…' : 'Delete'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
