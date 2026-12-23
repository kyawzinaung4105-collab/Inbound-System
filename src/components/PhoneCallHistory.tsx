import { useEffect, useState } from 'react';
import { Clock3, History, LoaderCircle } from 'lucide-react';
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
        <p className="flex items-center gap-2 py-4 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Loading call history…</p>
      ) : error ? (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">{error}</p>
      ) : records.length === 0 ? (
        <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">No previous calls were found for this phone number.</p>
      ) : (
        <div className="space-y-3">
          {records.map((record) => {
            const customer = getCustomer(record);
            const customerName = record.customer_name_snapshot ?? customer?.customer_name;
            return (
              <article key={record.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="rounded-md bg-teal-100 px-2 py-1 text-xs font-semibold text-teal-800">{record.call_type}</span>
                    <span className="text-sm font-medium text-slate-800">{record.call_reason}</span>
                    {customerName && <span className="text-sm text-slate-500">· {customerName}</span>}
                    {customer?.client_id && <span className="text-xs text-slate-500">Client ID: {customer.client_id}</span>}
                  </div>
                  <time dateTime={record.created_at} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-500">
                    <Clock3 className="h-3.5 w-3.5" />{displayTimestamp(record.created_at)}
                  </time>
                </div>
                {record.remark ? (
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{record.remark}</p>
                ) : (
                  <p className="mt-2 text-sm italic text-slate-400">No remark was saved for this call.</p>
                )}
                {record.creator_name && <p className="mt-2 text-xs text-slate-500">Recorded by {record.creator_name}</p>}
              </article>
            );
          })}
          {records.length === 50 && <p className="text-xs text-slate-500">Showing the 50 most recent matching calls.</p>}
        </div>
      )}
    </section>
  );
}
