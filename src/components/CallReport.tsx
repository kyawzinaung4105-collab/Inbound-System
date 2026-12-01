import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Download, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import DateRangeFilters from '@/components/DateRangeFilters';
import { fetchCallLogsInRange, getLatestCallTimestamp, type CallLogRow } from '@/lib/callLogs';
import {
  describeDateFilter,
  formatYangonDate,
  getDateRange,
  todayInYangon,
  yangonDateFromTimestamp,
  type DateFilterState,
} from '@/lib/dateRange';

const initialFilter: DateFilterState = {
  mode: 'latest',
  date: todayInYangon(),
  dayCount: 7,
  monthCount: 1,
};

function getCustomer(row: CallLogRow) {
  return Array.isArray(row.customers) ? row.customers[0] ?? null : row.customers;
}

function displayTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Yangon',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function CallReport({ onBack }: { onBack: () => void }) {
  const [filter, setFilter] = useState<DateFilterState>(initialFilter);
  const [records, setRecords] = useState<CallLogRow[]>([]);
  const [latestDate, setLatestDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadReport = useCallback(async (activeFilter: DateFilterState) => {
    setLoading(true);
    setMessage(null);

    let mostRecentDate: string | null = null;
    if (activeFilter.mode === 'latest') {
      const { data: latestRecord, error: latestError } = await getLatestCallTimestamp();
      if (latestError) {
        setRecords([]);
        setLatestDate(null);
        setMessage('Could not load the report. Apply the latest Supabase migrations and check database permissions.');
        setLoading(false);
        return;
      }
      mostRecentDate = yangonDateFromTimestamp(latestRecord?.created_at);
      setLatestDate(mostRecentDate);
      if (mostRecentDate) {
        const latestDay = mostRecentDate;
        setFilter((current) => ({ ...current, date: latestDay }));
      }
    }

    const range = getDateRange(activeFilter, mostRecentDate);
    const { data, error } = await fetchCallLogsInRange(range.start, range.end);
    setLoading(false);

    if (error || !data) {
      setRecords([]);
      setMessage('Could not load the report. Apply the latest Supabase migrations and check database permissions.');
      return;
    }

    setRecords(data);
    setMessage(`${data.length} call record${data.length === 1 ? '' : 's'} found for ${describeDateFilter(activeFilter, mostRecentDate)}.`);
  }, []);

  useEffect(() => {
    void loadReport(initialFilter);
  }, [loadReport]);

  function exportReport() {
    if (!records.length) return;
    const headers = ['Customer Ph No', 'Customer Name', 'Client ID', 'Customer Type', 'Call Type', 'Creator Name', 'Call Reason', 'Created Date (Myanmar)', 'Remark'];
    const rows = records.map((row) => {
      const customer = getCustomer(row);
      return {
        'Customer Ph No': customer?.phone ?? '',
        'Customer Name': customer?.customer_name ?? '',
        'Client ID': customer?.client_id ?? '',
        'Customer Type': row.customer_type ?? '',
        'Call Type': row.call_type ?? '',
        'Creator Name': row.creator_name ?? '',
        'Call Reason': row.call_reason ?? '',
        'Created Date (Myanmar)': displayTimestamp(row.created_at),
        Remark: row.remark ?? '',
      };
    });

    const sheet = XLSX.utils.json_to_sheet(rows, { header: headers });
    sheet['!cols'] = headers.map((header) => ({ wch: Math.max(header.length + 2, 18) }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Call Report');
    const range = getDateRange(filter, latestDate);
    XLSX.writeFile(workbook, `inbound-call-report-${range.startDate}-to-${range.endDateExclusive}.xlsx`);
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back to call entry">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="flex-1">
          <h2 className="text-base font-semibold text-slate-900">Call Report</h2>
          <p className="text-sm text-slate-500">Search call records by date and export the matching results.</p>
        </div>
      </div>

      <DateRangeFilters
        filter={filter}
        onChange={setFilter}
        onSearch={() => void loadReport(filter)}
        loading={loading}
        searchLabel="Search Report"
        latestDate={latestDate}
      />

      {message && <p className="mt-4 rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-800">{message}</p>}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <FileSpreadsheet className="h-4 w-4 text-teal-700" />
          {records.length} matching record{records.length === 1 ? '' : 's'}
          {latestDate && filter.mode === 'latest' && <span className="font-normal text-slate-500">· {formatYangonDate(latestDate)}</span>}
        </div>
        <button
          type="button"
          onClick={exportReport}
          disabled={loading || records.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4" /> Export Excel
        </button>
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-slate-500">Loading report...</p>
      ) : records.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">No call records match this date range.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-[900px] w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Date / Time</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Call Type</th>
                <th className="px-4 py-3">Creator</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Remark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.slice(0, 20).map((row) => {
                const customer = getCustomer(row);
                return (
                  <tr key={row.id} className="align-top text-slate-700">
                    <td className="whitespace-nowrap px-4 py-3">{displayTimestamp(row.created_at)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.phone ?? '—'}</td>
                    <td className="px-4 py-3">{customer?.customer_name || '—'}</td>
                    <td className="px-4 py-3">{row.customer_type}</td>
                    <td className="px-4 py-3">{row.call_type}</td>
                    <td className="px-4 py-3">{row.creator_name || '—'}</td>
                    <td className="px-4 py-3">{row.call_reason}</td>
                    <td className="max-w-xs whitespace-pre-wrap px-4 py-3">{row.remark || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {records.length > 20 && <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">Showing the first 20 rows here. Export Excel to get all {records.length} matching records.</p>}
        </div>
      )}
    </section>
  );
}
