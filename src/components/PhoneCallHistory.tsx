import { useEffect, useState } from 'react';
import { History, LoaderCircle } from 'lucide-react';
import { fetchPhoneCallHistory, type CallLogRow } from '@/lib/callLogs';

function displayTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Yangon',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function getCustomer(record: CallLogRow) {
  return Array.isArray(record.customers) ? record.customers[0] ?? null : record.customers;
}

function customerTypeLabel(value: CallLogRow['customer_type']) {
  return value === 'Old' ? 'Old Customer' : 'New Customer';
}

export default function PhoneCallHistory({ phone }: { phone: string }) {
  const [records, setRecords] = useState<CallLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    void fetchPhoneCallHistory(phone).then(({ data, error: queryError }) => {
      if (cancelled) return;
      if (queryError || !data) {
        setRecords([]);
        setError('Could not load the history for this phone number.');
      } else {
        setRecords(data);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [phone]);

  return (
    <section className="mt-7 border-t border-slate-100 pt-6" aria-labelledby="phone-call-history-title">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <History className="h-4 w-4 text-teal-700" />
        <h3 id="phone-call-history-title" className="text-sm font-semibold text-slate-900">Call History for This Phone Number</h3>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">{phone}</span>
        {!loading && !error && <span className="text-xs text-slate-500">{records.length} record{records.length === 1 ? '' : 's'}</span>}
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Loading call history…</p>
      ) : error ? (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">{error}</p>
      ) : records.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">No previous calls were found for this phone number.</p>
      ) : (
        <div className="mt-4 max-h-[55vh] overflow-auto rounded-b-xl border border-slate-200">
          <table className="min-w-[1080px] w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Date / Time</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Client ID</th>
                <th className="px-4 py-3">Branch</th>
                <th className="px-4 py-3">Branch Type</th>
                <th className="px-4 py-3">Customer Type</th>
                <th className="px-4 py-3">Call Type</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Creator</th>
                <th className="px-4 py-3">Remark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record) => {
                const customer = getCustomer(record);
                return (
                  <tr key={record.id} className="align-top text-slate-700">
                    <td className="whitespace-nowrap px-4 py-3">{displayTimestamp(record.created_at)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.phone ?? record.phone_snapshot ?? phone}</td>
                    <td className="px-4 py-3">{record.customer_name_snapshot || customer?.customer_name || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.client_id || '—'}</td>
                    <td className="px-4 py-3">{record.branch_name_snapshot || customer?.branch_name || '—'}</td>
                    <td className="px-4 py-3">{record.branch_type_snapshot || customer?.branch_type || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customerTypeLabel(record.customer_type)}</td>
                    <td className="px-4 py-3">{record.call_type}</td>
                    <td className="px-4 py-3">{record.call_reason}</td>
                    <td className="px-4 py-3">{record.creator_name || '—'}</td>
                    <td className="max-w-xs whitespace-pre-wrap px-4 py-3">{record.remark || '—'}</td>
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
