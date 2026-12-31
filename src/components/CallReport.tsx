import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Download, FileSpreadsheet, Trash2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import DateRangeFilters from '@/components/DateRangeFilters';
import RecordPagination from '@/components/RecordPagination';
import { supabase } from '@/lib/supabase';
import { fetchCallLogsInRange, getCallOwnerKey, getCallOwnerOptions, type CallLogRow } from '@/lib/callLogs';
import {
  describeDateFilter,
  getDateRange,
  todayInYangon,
  type DateFilterState,
} from '@/lib/dateRange';

const initialFilter: DateFilterState = {
  mode: 'today',
  date: todayInYangon(),
  dayCount: 7,
  monthCount: 1,
};

function getCustomer(row: CallLogRow) {
  const customer = Array.isArray(row.customers) ? row.customers[0] ?? null : row.customers;
  if (!customer) return null;
  return {
    ...customer,
    phone: row.phone_snapshot ?? customer.phone,
    customer_name: row.customer_name_snapshot ?? customer.customer_name,
    branch_name: row.branch_name_snapshot ?? customer.branch_name,
    branch_type: row.branch_type_snapshot ?? customer.branch_type,
  };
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
  const [creatorFilter, setCreatorFilter] = useState('');
  const [creatorFilterLabel, setCreatorFilterLabel] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchedFilterKey, setSearchedFilterKey] = useState(() => JSON.stringify(initialFilter));
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filterKey = JSON.stringify(filter);
  const creatorOptions = getCallOwnerOptions(records);
  const selectedOwner = creatorOptions.find(option => option.key === creatorFilter)
    ?? (creatorFilter ? { key: creatorFilter, label: creatorFilterLabel || 'Selected staff' } : undefined);
  const visibleRecords = creatorFilter
    ? records.filter(record => getCallOwnerKey(record) === creatorFilter)
    : records;
  const pageRecords = visibleRecords.slice((page - 1) * pageSize, page * pageSize);
  const canDeleteCurrentSearch = searchedFilterKey === filterKey && !creatorFilter;

  const loadReport = useCallback(async (activeFilter: DateFilterState) => {
    setLoading(true);
    setMessage(null);

    const range = getDateRange(activeFilter);
    const { data, error } = await fetchCallLogsInRange(range.start, range.end);
    setLoading(false);

    if (error || !data) {
      setRecords([]);
      setPage(1);
      setMessage('Could not load the report. Apply the latest Supabase migrations and check database permissions.');
      return;
    }

    setRecords(data);
    setPage(1);
    setSearchedFilterKey(JSON.stringify(activeFilter));
    setMessage(`${data.length} call record${data.length === 1 ? '' : 's'} found for ${describeDateFilter(activeFilter)}.`);
  }, []);

  useEffect(() => {
    void loadReport(initialFilter);
  }, [loadReport]);

  async function deleteReportData() {
    if (!records.length || deleting) return;
    if (!canDeleteCurrentSearch) {
      setMessage('Please click Search Report again after changing the date filter before deleting data.');
      return;
    }
    const { data: archiveReady, error: archiveError } = await supabase.rpc('phone_call_history_archive_ready');
    if (archiveError || archiveReady !== true) {
      setMessage('Safe report deletion is not enabled yet. Apply the phone-history archive database migration first. No records were deleted.');
      return;
    }
    const range = getDateRange(filter);
    const matchedCount = records.length;
    const confirmed = window.confirm(
      `Delete ${matchedCount} call report record${matchedCount === 1 ? '' : 's'} for ${describeDateFilter(filter)}?\n\nCall dates from 2027 onward will be saved as compact Dashboard summaries, and Call History for This Phone Number will continue to show the latest 50 calls for each number. Earlier call records will be permanently deleted and will not remain in phone history. Customer Database records will not be deleted. This action cannot be undone.`
    );
    if (!confirmed) return;

    setDeleting(true);
    setMessage(null);
    const { data: deletedCount, error } = await supabase.rpc('delete_call_logs_in_range', {
      range_start: range.start,
      range_end: range.end,
    });
    if (error) {
      setDeleting(false);
      setMessage(`Could not delete call report data. ${error.message}`);
      return;
    }
    if (!deletedCount) {
      setDeleting(false);
      setMessage('No call report records were deleted. Check that your account is Admin or Supervisor and that the latest Supabase permissions are applied.');
      return;
    }
    await loadReport(filter);
    setDeleting(false);
    setMessage(`${deletedCount} call report record${deletedCount === 1 ? '' : 's'} deleted. Dashboard summaries and the latest 50 calls per number from 2027 onward were preserved; Customer Database records were kept.`);
  }

  function exportReport() {
    if (!visibleRecords.length) return;
    const headers = ['Customer Ph No', 'Customer Name', 'Branch Name', 'Branch Type', 'Client ID', 'Customer Type', 'Call Type', 'Creator Name', 'Call Reason', 'Created Date (Myanmar)', 'Remark'];
    const rows = visibleRecords.map((row) => {
      const customer = getCustomer(row);
      return {
        'Customer Ph No': customer?.phone ?? '',
        'Customer Name': customer?.customer_name ?? '',
        'Branch Name': customer?.branch_name ?? '',
        'Branch Type': customer?.branch_type ?? '',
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
    const summary = XLSX.utils.aoa_to_sheet([
      ['Report item', 'Value'],
      ['Selected user', selectedOwner?.label ?? 'All users'],
      ['Record count', visibleRecords.length],
      ['Date range', describeDateFilter(filter)],
    ]);
    XLSX.utils.book_append_sheet(workbook, summary, 'Summary');
    XLSX.utils.book_append_sheet(workbook, sheet, 'Call Report');
    const range = getDateRange(filter);
    const ownerSuffix = selectedOwner ? `-${selectedOwner.label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}` : '';
    XLSX.writeFile(workbook, `inbound-call-report${ownerSuffix}-${range.startDate}-to-${range.endDateExclusive}.xlsx`);
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="sticky top-0 z-20 -mx-5 bg-white/95 px-5 pb-3 pt-2 shadow-sm backdrop-blur sm:-mx-8 sm:px-8">
        <div className="mb-4 flex items-center gap-3">
          <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back to call entry">
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex-1">
            <h2 className="text-base font-semibold text-slate-900">Call Report</h2>
          </div>
        </div>

        <DateRangeFilters
          filter={filter}
          onChange={setFilter}
          onSearch={() => void loadReport(filter)}
          loading={loading}
          searchLabel="Search Report"
        />

        <div className="mt-3 max-w-sm">
          <label htmlFor="report-creator-filter" className="mb-1.5 block text-sm font-medium text-slate-700">Filter by staff</label>
          <select id="report-creator-filter" value={creatorFilter} onChange={(event) => {
            const key = event.target.value;
            setCreatorFilter(key);
            setCreatorFilterLabel(creatorOptions.find(option => option.key === key)?.label ?? '');
            setPage(1);
          }} disabled={!records.length} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 disabled:bg-slate-50">
            <option value="">All staff</option>
            {creatorFilter && !creatorOptions.some(option => option.key === creatorFilter) && <option value={creatorFilter}>{creatorFilterLabel || 'Selected staff'}</option>}
            {creatorOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
          </select>
        </div>
      </div>

      {message && <p className="mt-4 rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-800">{message}</p>}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <FileSpreadsheet className="h-4 w-4 text-teal-700" />
          {visibleRecords.length} matching record{visibleRecords.length === 1 ? '' : 's'}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportReport}
            disabled={loading || deleting || visibleRecords.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Export Excel
          </button>
          <button
            type="button"
            onClick={() => void deleteReportData()}
            disabled={loading || deleting || records.length === 0 || !canDeleteCurrentSearch}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" /> {deleting ? 'Deleting...' : 'Delete Report Data'}
          </button>
        </div>
      </div>

      {!canDeleteCurrentSearch && records.length > 0 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">{creatorFilter ? 'Clear the staff filter to enable deleting the whole date-range report.' : 'Date filter changed. Search again to refresh the report before deleting.'}</p>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-slate-500">Loading report...</p>
      ) : visibleRecords.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">No call records match this date range.</p>
      ) : (
        <div className="mt-4">
          <RecordPagination page={page} pageSize={pageSize} total={visibleRecords.length} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
          <div className="max-h-[65vh] overflow-auto rounded-b-xl border border-slate-200">
            <table className="min-w-[1020px] w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Date / Time</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Client ID</th>
                <th className="px-4 py-3">Branch</th>
                <th className="px-4 py-3">Branch Type</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Call Type</th>
                <th className="px-4 py-3">Creator</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Remark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRecords.map((row) => {
                const customer = getCustomer(row);
                return (
                  <tr key={row.id} className="align-top text-slate-700">
                    <td className="whitespace-nowrap px-4 py-3">{displayTimestamp(row.created_at)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.phone ?? '—'}</td>
                    <td className="px-4 py-3">{customer?.customer_name || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.client_id || '—'}</td>
                    <td className="px-4 py-3">{customer?.branch_name || '—'}</td>
                    <td className="px-4 py-3">{customer?.branch_type || '—'}</td>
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
          </div>
        </div>
      )}
    </section>
  );
}
