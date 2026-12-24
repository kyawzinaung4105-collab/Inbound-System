import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Pencil, X } from 'lucide-react';
import DateRangeFilters from '@/components/DateRangeFilters';
import RecordPagination from '@/components/RecordPagination';
import { fetchCallLogsInRange, getCallOwnerKey, getCallOwnerOptions, type CallLogRow } from '@/lib/callLogs';
import {
  describeDateFilter,
  getDateRange,
  todayInYangon,
  type DateFilterState,
} from '@/lib/dateRange';
import { supabase, type AppRole, type CallOption } from '@/lib/supabase';
import { getMyanmarPhoneError, normalizeMyanmarPhone } from '@/lib/phone';

interface EditValues {
  created_at: string;
  phone: string;
  customer_name: string;
  client_id: string;
  nrc_no: string;
  detail_address: string;
  village: string;
  branch_name: string;
  branch_type: string;
  call_type: string;
  call_reason: string;
  customer_type: 'Old' | 'New';
  remark: string;
  creator_name: string;
}

const selectCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500';
const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500';
const labelCls = 'mb-1.5 block text-sm font-medium text-slate-700';
const initialFilter: DateFilterState = {
  mode: 'today',
  date: todayInYangon(),
  dayCount: 7,
  monthCount: 1,
};

function getCustomer(record: CallLogRow) {
  const customer = Array.isArray(record.customers) ? record.customers[0] ?? null : record.customers;
  if (!customer) return null;
  return {
    ...customer,
    phone: record.phone_snapshot ?? customer.phone,
    customer_name: record.customer_name_snapshot ?? customer.customer_name,
    branch_name: record.branch_name_snapshot ?? customer.branch_name,
    branch_type: record.branch_type_snapshot ?? customer.branch_type,
  };
}

function toMyanmarDateTimeInput(value: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Yangon',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

function displayTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Yangon',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function CallHistory({
  onBack,
  callTypes,
  callReasons,
  role,
  userId,
}: {
  onBack: () => void;
  callTypes: CallOption[];
  callReasons: CallOption[];
  role: AppRole;
  userId: string;
}) {
  const [records, setRecords] = useState<CallLogRow[]>([]);
  const [creatorFilter, setCreatorFilter] = useState('');
  const [creatorFilterLabel, setCreatorFilterLabel] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [filter, setFilter] = useState<DateFilterState>(initialFilter);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<Array<{ name: string; branch_type: string | null }>>([]);
  const [branchOpen, setBranchOpen] = useState(false);
  const [editing, setEditing] = useState<CallLogRow | null>(null);
  const [editValues, setEditValues] = useState<EditValues>({
    created_at: '',
    phone: '',
    customer_name: '',
    client_id: '',
    nrc_no: '',
    detail_address: '',
    village: '',
    branch_name: '',
    branch_type: '',
    call_type: '',
    call_reason: '',
    customer_type: 'New',
    remark: '',
    creator_name: '',
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const creatorOptions = getCallOwnerOptions(records);
  const visibleRecords = creatorFilter
    ? records.filter(record => getCallOwnerKey(record) === creatorFilter)
    : records;
  const pageRecords = visibleRecords.slice((page - 1) * pageSize, page * pageSize);

  const loadHistory = useCallback(async (activeFilter: DateFilterState) => {
    setLoading(true);
    setError(null);

    const ownerId = role === 'user' ? userId : undefined;
    const range = getDateRange(activeFilter);
    const { data, error: queryError } = await fetchCallLogsInRange(range.start, range.end, ownerId);
    if (queryError || !data) {
      setError('Could not load history. Apply the latest Supabase migrations and check database permissions.');
      setRecords([]);
    } else {
      setRecords(data);
    }
    setPage(1);
    setLoading(false);
  }, [role, userId]);

  useEffect(() => {
    void loadHistory(initialFilter);
  }, [loadHistory]);

  useEffect(() => {
    let cancelled = false;
    void supabase.from('branches').select('name, branch_type').order('name').then(({ data }) => {
      if (!cancelled) setBranches((data ?? []).map((branch) => ({
        name: branch.name,
        branch_type: branch.branch_type ?? null,
      })));
    });
    return () => { cancelled = true; };
  }, []);

  function startEditing(record: CallLogRow) {
    setMessage(null);
    setEditing(record);
    const customer = getCustomer(record);
    const branchName = customer?.branch_name ?? '';
    const matchedBranch = branches.find((branch) => branch.name.toLowerCase() === branchName.trim().toLowerCase());
    setEditValues({
      created_at: toMyanmarDateTimeInput(record.created_at),
      phone: customer?.phone ?? '',
      customer_name: customer?.customer_name ?? '',
      client_id: customer?.client_id ?? '',
      nrc_no: customer?.nrc_no ?? '',
      detail_address: customer?.detail_address ?? '',
      village: customer?.village ?? '',
      branch_name: branchName,
      branch_type: matchedBranch?.branch_type ?? customer?.branch_type ?? '',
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
    const phone = normalizeMyanmarPhone(editValues.phone);
    const createdAt = new Date(`${editValues.created_at}:00+06:30`);
    if (!editValues.created_at || Number.isNaN(createdAt.getTime())) {
      setMessage('Please enter a valid date and time.');
      setSaving(false);
      return;
    }
    const phoneError = getMyanmarPhoneError(editValues.phone);
    if (phoneError) {
      setMessage(phoneError);
      setSaving(false);
      return;
    }

    const customerValues = {
      phone,
      customer_name: editValues.customer_name.trim() || null,
      client_id: editValues.client_id.trim() || null,
      nrc_no: editValues.nrc_no.trim() || null,
      detail_address: editValues.detail_address.trim() || null,
      village: editValues.village.trim() || null,
      branch_name: editValues.branch_name.trim() || null,
      branch_type: editValues.branch_type.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const customerId = editing.customer_id;
    const { error: customerError } = await supabase
      .from('customers')
      .update(customerValues)
      .eq('id', customerId);
    if (customerError) {
      setSaving(false);
      setMessage(customerError.code === '23505'
        ? 'A customer record with conflicting unique information already exists.'
        : `Could not update customer information. ${customerError.message}`);
      return;
    }
    const { error: updateError } = await supabase
      .from('call_logs')
      .update({
        customer_id: customerId,
        created_at: createdAt.toISOString(),
        call_type: editValues.call_type,
        call_reason: editValues.call_reason,
        customer_type: editValues.customer_type,
        remark: editValues.remark.trim() || null,
        phone_snapshot: phone,
        customer_name_snapshot: customerValues.customer_name,
        branch_name_snapshot: customerValues.branch_name,
        branch_type_snapshot: customerValues.branch_type,
      })
      .eq('id', editing.id);
    setSaving(false);

    if (updateError) {
      setMessage('Customer information was updated, but the call record could not be updated.');
      return;
    }

    setEditing(null);
    setMessage('Record updated.');
    await loadHistory(filter);
  }

  const customerTypeLabel = (value: string) => value === 'Old' ? 'Old' : 'New';

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="sticky top-0 z-20 -mx-5 bg-white/95 px-5 pb-3 pt-2 shadow-sm backdrop-blur sm:-mx-8 sm:px-8">
        <div className="mb-4 flex items-center gap-3">
          <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back to call entry">
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex-1">
            <h2 className="text-base font-semibold text-slate-900">Call History</h2>
          </div>
          <button type="button" onClick={() => void loadHistory(filter)} disabled={loading} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            Refresh
          </button>
        </div>

        <DateRangeFilters
          filter={filter}
          onChange={setFilter}
          onSearch={() => void loadHistory(filter)}
          loading={loading}
          searchLabel="Search History"
          showAll
        />

        {(role === 'admin' || role === 'supervisor') && (
          <div className="mt-3 max-w-sm">
            <label htmlFor="history-creator-filter" className={labelCls}>Filter history by staff</label>
            <select id="history-creator-filter" value={creatorFilter} onChange={(event) => {
              const key = event.target.value;
              setCreatorFilter(key);
              setCreatorFilterLabel(creatorOptions.find(option => option.key === key)?.label ?? '');
              setPage(1);
            }} disabled={!records.length} className={selectCls}>
              <option value="">All staff</option>
              {creatorFilter && !creatorOptions.some(option => option.key === creatorFilter) && <option value={creatorFilter}>{creatorFilterLabel || 'Selected staff'}</option>}
              {creatorOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
        <span>{describeDateFilter(filter)}</span>
        <span>{visibleRecords.length} record{visibleRecords.length === 1 ? '' : 's'}{creatorFilterLabel ? ` · ${creatorFilterLabel}` : ''}</span>
      </div>

      {message && <p className="mt-4 rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-800">{message}</p>}
      {error && <p className="mt-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

      {editing && (
        <form onSubmit={(event) => void saveEdit(event)} className="mt-5 rounded-xl border border-teal-200 bg-teal-50/50 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Edit call record</h3>
            <button type="button" onClick={() => setEditing(null)} className="rounded p-1 text-slate-500 hover:bg-white" aria-label="Cancel editing">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Date / Time</label>
              <input required type="datetime-local" className={inputCls} value={editValues.created_at} onChange={(event) => setEditValues((current) => ({ ...current, created_at: event.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>Customer Phone</label>
              <input required className={inputCls} value={editValues.phone} onChange={(event) => setEditValues((current) => ({ ...current, phone: event.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>Customer Name</label>
              <input className={inputCls} value={editValues.customer_name} onChange={(event) => setEditValues((current) => ({ ...current, customer_name: event.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>Client</label>
              <input className={inputCls} value={editValues.client_id} onChange={(event) => setEditValues((current) => ({ ...current, client_id: event.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>NRC</label>
              <input className={inputCls} value={editValues.nrc_no} onChange={(event) => setEditValues((current) => ({ ...current, nrc_no: event.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>Address</label>
              <input className={inputCls} value={editValues.detail_address} onChange={(event) => setEditValues((current) => ({ ...current, detail_address: event.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>Village</label>
              <input className={inputCls} value={editValues.village} onChange={(event) => setEditValues((current) => ({ ...current, village: event.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>Branch Name</label>
              <input
                className={inputCls}
                value={editValues.branch_name}
                onChange={(event) => {
                  const branchName = event.target.value;
                  const matchedBranch = branches.find((branch) => branch.name.toLowerCase() === branchName.trim().toLowerCase());
                  setEditValues((current) => ({
                    ...current,
                    branch_name: branchName,
                    branch_type: matchedBranch?.branch_type ?? '',
                  }));
                  setBranchOpen(true);
                }}
                onFocus={() => setBranchOpen(true)}
                onBlur={() => window.setTimeout(() => setBranchOpen(false), 150)}
                placeholder="Type to search Branch Name"
                role="combobox"
                aria-expanded={branchOpen}
                aria-autocomplete="list"
              />
              {branchOpen && (
                <div className="relative">
                  <div className="absolute left-0 right-0 top-0 z-20 mt-1 max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                    {branches.filter((branch) => !editValues.branch_name.trim() || branch.name.toLowerCase().startsWith(editValues.branch_name.trim().toLowerCase())).length > 0 ? (
                      branches
                        .filter((branch) => !editValues.branch_name.trim() || branch.name.toLowerCase().startsWith(editValues.branch_name.trim().toLowerCase()))
                        .map((branch) => (
                          <button
                            type="button"
                            key={branch.name}
                            className="block w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-teal-50"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                              setEditValues((current) => ({ ...current, branch_name: branch.name, branch_type: branch.branch_type ?? '' }));
                              setBranchOpen(false);
                            }}
                          >
                            <span className="block">{branch.name}</span>
                            {branch.branch_type && <span className="block text-xs text-slate-400">{branch.branch_type}</span>}
                          </button>
                        ))
                    ) : (
                      <p className="px-3.5 py-2 text-sm text-slate-500">No matching Branch Name</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div>
              <label className={labelCls}>Branch Type</label>
              <input className={`${inputCls} bg-slate-50`} value={editValues.branch_type} readOnly aria-readonly="true" placeholder="Auto-selected from Branch Name" />
            </div>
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
              <input readOnly aria-readonly="true" className={inputCls + ' cursor-not-allowed bg-slate-100 text-slate-500'} value={editValues.creator_name} />
              <p className="mt-1 text-xs text-slate-500">Creator Name cannot be changed.</p>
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
        <p className="py-8 text-center text-sm text-slate-500">Loading call history...</p>
      ) : visibleRecords.length === 0 && !error ? (
        <p className="py-8 text-center text-sm text-slate-500">No calls match this date range.</p>
      ) : visibleRecords.length > 0 ? (
        <div className="mt-5">
          <RecordPagination page={page} pageSize={pageSize} total={visibleRecords.length} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
          <div className="max-h-[65vh] overflow-auto rounded-b-xl border border-slate-200">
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
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRecords.map((record) => {
                const customer = getCustomer(record);
                return (
                  <tr key={record.id} className="align-top text-slate-700">
                    <td className="whitespace-nowrap px-4 py-3">{displayTimestamp(record.created_at)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.phone ?? '—'}</td>
                    <td className="px-4 py-3">{customer?.customer_name || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{customer?.client_id || '—'}</td>
                    <td className="px-4 py-3">{customer?.branch_name || '—'}</td>
                    <td className="px-4 py-3">{customer?.branch_type || '—'}</td>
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
        </div>
      ) : null}
    </section>
  );
}
