import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, BarChart3, CalendarDays, PhoneCall, Repeat2, TrendingUp, UserRoundPlus, Users } from 'lucide-react';
import { supabase, type AppRole } from '@/lib/supabase';
import { getCallOwnerKey } from '@/lib/callLogs';
import { todayInYangon } from '@/lib/dateRange';

interface DashboardCall {
  call_date: string;
  user_id: string | null;
  call_type: string;
  call_reason: string;
  customer_type: 'Old' | 'New';
  creator_name: string | null;
  call_count: number;
}

const pageSize = 1000;
const cardClass = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

function shiftDate(dateKey: string, amount: number) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function shiftMonth(monthKey: string, amount: number) {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + amount, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getMonthRange(monthKey: string) {
  const startDate = `${monthKey}-01`;
  const endDateExclusive = `${shiftMonth(monthKey, 1)}-01`;
  return {
    start: new Date(`${startDate}T00:00:00+06:30`).toISOString(),
    end: new Date(`${endDateExclusive}T00:00:00+06:30`).toISOString(),
    startDate,
    endDateExclusive,
  };
}

function getYearRange(year: string) {
  const startDate = `${year}-01-01`;
  const endDateExclusive = `${Number(year) + 1}-01-01`;
  return {
    start: new Date(`${startDate}T00:00:00+06:30`).toISOString(),
    end: new Date(`${endDateExclusive}T00:00:00+06:30`).toISOString(),
    startDate,
    endDateExclusive,
  };
}

function formatMonthName(month: number) {
  return new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2000, month - 1, 1)));
}

function formatShortMonth(monthKey: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' })
    .format(new Date(`${monthKey}-01T00:00:00Z`));
}

function formatDayMonth(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC', day: '2-digit', month: 'short',
  }).formatToParts(date);
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${day}-${month}`;
}

function countLabels(values: Array<{ value: string | null; count: number }>) {
  const counts = new Map<string, number>();
  values.forEach(({ value, count }) => {
    const label = value?.trim() || 'Unspecified';
    counts.set(label, (counts.get(label) ?? 0) + count);
  });
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function BreakdownCard({ title, icon, rows, emptyLabel }: {
  title: string;
  icon: ReactNode;
  rows: Array<{ label: string; count: number }>;
  emptyLabel: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section className={cardClass}>
      <div className="mb-5 flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">{icon}</span>
        <h3 className="font-semibold text-slate-900">{title}</h3>
      </div>
      {rows.length === 0 ? <p className="py-5 text-sm text-slate-500">{emptyLabel}</p> : <div className="space-y-4">
        {rows.map((row) => (
          <div key={row.label}>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-medium text-slate-700" title={row.label}>{row.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-slate-900">{row.count.toLocaleString()}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${Math.max(4, (row.count / max) * 100)}%` }} /></div>
          </div>
        ))}
      </div>}
    </section>
  );
}

export default function Dashboard({ role }: { role: AppRole }) {
  const [currentMonth] = useState(() => todayInYangon().slice(0, 7));
  const currentYear = currentMonth.slice(0, 4);
  const currentMonthNumber = Number(currentMonth.slice(5, 7));
  const firstAvailableMonth = currentMonth < '2027-01' ? '2026-01' : '2027-01';
  const firstAvailableYear = Number(firstAvailableMonth.slice(0, 4));
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number | 'all'>(currentMonthNumber);
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [records, setRecords] = useState<DashboardCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const yearOptions = useMemo(() => {
    const years: string[] = [];
    for (let year = Number(currentYear); year >= firstAvailableYear; year -= 1) years.push(String(year));
    return years;
  }, [currentYear, firstAvailableYear]);
  const monthOptions = useMemo(() => {
    const firstMonth = selectedYear === String(firstAvailableYear) ? Number(firstAvailableMonth.slice(5, 7)) : 1;
    const lastMonth = selectedYear === currentYear ? currentMonthNumber : 12;
    const months: number[] = [];
    for (let month = lastMonth; month >= firstMonth; month -= 1) months.push(month);
    return months;
  }, [currentYear, currentMonthNumber, firstAvailableMonth, firstAvailableYear, selectedYear]);
  const isYearView = selectedMonth === 'all';
  const selectedPeriod = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
  const range = useMemo(
    () => isYearView ? getYearRange(selectedYear) : getMonthRange(selectedPeriod),
    [isYearView, selectedPeriod, selectedYear],
  );
  const canViewAll = role === 'admin' || role === 'supervisor';

  useEffect(() => {
    let cancelled = false;
    async function loadDashboard() {
      setLoading(true);
      setError(null);
      const rows: DashboardCall[] = [];
      let offset = 0;
      while (true) {
        const query = supabase.rpc('get_dashboard_call_summary', {
          p_range_start: range.start,
          p_range_end: range.end,
        })
          .order('call_date', { ascending: true })
          .order('user_id', { ascending: true, nullsFirst: true })
          .order('creator_name', { ascending: true, nullsFirst: true })
          .order('call_type', { ascending: true })
          .order('call_reason', { ascending: true })
          .order('customer_type', { ascending: true })
          .range(offset, offset + pageSize - 1);
        const { data, error: queryError } = await query;
        if (queryError) {
          if (!cancelled) { setError(`Could not load dashboard data. ${queryError.message}`); setRecords([]); setLoading(false); }
          return;
        }
        const page = ((data ?? []) as Array<Omit<DashboardCall, 'call_count'> & { call_count: number | string }>)
          .map((row) => ({ ...row, call_count: Number(row.call_count) }));
        rows.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      if (!cancelled) { setRecords(rows); setLoading(false); }
    }
    void loadDashboard();
    return () => { cancelled = true; };
  }, [range.start, range.end]);

  const ownerOptions = useMemo(() => {
    const owners = new Map<string, string>();
    records.forEach((record) => {
      const key = getCallOwnerKey(record);
      if (!owners.has(key)) owners.set(key, record.creator_name?.trim() || 'Unknown user');
    });
    const labelCounts = new Map<string, number>();
    owners.forEach((label) => labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1));
    return [...owners].map(([key, label]) => ({
      key,
      label: (labelCounts.get(label) ?? 0) > 1 ? `${label} · ${key.slice(-6)}` : label,
    })).sort((a, b) => a.label.localeCompare(b.label));
  }, [records]);
  const filteredRecords = useMemo(() => !employeeFilter ? records : records.filter((record) => getCallOwnerKey(record) === employeeFilter), [records, employeeFilter]);
  const timeline = useMemo(() => {
    const counts = new Map<string, number>();
    filteredRecords.forEach((record) => {
      const key = isYearView ? record.call_date.slice(0, 7) : record.call_date;
      counts.set(key, (counts.get(key) ?? 0) + record.call_count);
    });
    const periods: Array<{ key: string; count: number }> = [];
    if (isYearView) {
      for (let key = range.startDate.slice(0, 7); key < range.endDateExclusive.slice(0, 7); key = shiftMonth(key, 1)) {
        periods.push({ key, count: counts.get(key) ?? 0 });
      }
    } else {
      for (let key = range.startDate; key < range.endDateExclusive; key = shiftDate(key, 1)) {
        periods.push({ key, count: counts.get(key) ?? 0 });
      }
    }
    return periods;
  }, [filteredRecords, isYearView, range.startDate, range.endDateExclusive]);
  const callTypes = useMemo(() => countLabels(filteredRecords.map((record) => ({ value: record.call_type, count: record.call_count }))).slice(0, 6), [filteredRecords]);
  const callReasons = useMemo(() => countLabels(filteredRecords.map((record) => ({ value: record.call_reason, count: record.call_count }))).slice(0, 6), [filteredRecords]);
  const employees = useMemo(() => {
    const ownerLabels = new Map(ownerOptions.map((owner) => [owner.key, owner.label]));
    const counts = new Map<string, { key: string; label: string; count: number }>();
    records.forEach((record) => {
      const key = getCallOwnerKey(record);
      const current = counts.get(key);
      counts.set(key, { key, label: ownerLabels.get(key) ?? 'Unknown user', count: (current?.count ?? 0) + record.call_count });
    });
    return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 6);
  }, [records, ownerOptions]);
  const maxTrend = Math.max(1, ...timeline.map((day) => day.count));
  const totalCalls = filteredRecords.reduce((total, record) => total + record.call_count, 0);
  const newCalls = filteredRecords.reduce((total, record) => total + (record.customer_type === 'New' ? record.call_count : 0), 0);
  const returningCalls = filteredRecords.reduce((total, record) => total + (record.customer_type === 'Old' ? record.call_count : 0), 0);
  const rangeLabel = isYearView ? `Year ${selectedYear}` : `${formatDayMonth(range.startDate)} – ${formatDayMonth(shiftDate(range.endDateExclusive, -1))}`;

  const metrics = [
    { label: 'Total Calls', value: totalCalls.toLocaleString(), icon: PhoneCall, color: 'bg-teal-50 text-teal-700' },
    { label: 'New Customers', value: newCalls.toLocaleString(), icon: UserRoundPlus, color: 'bg-blue-50 text-blue-700' },
    { label: 'Old Customer', value: returningCalls.toLocaleString(), icon: Repeat2, color: 'bg-violet-50 text-violet-700' },
  ];

  return (
    <div className="mx-auto max-w-[1600px] space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-teal-700"><BarChart3 className="h-4 w-4" /> Call centre overview</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Dashboard</h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Year
            <select value={selectedYear} onChange={(event) => {
              const year = event.target.value;
              setSelectedYear(year);
              if (year === currentYear && selectedMonth !== 'all') setSelectedMonth(currentMonthNumber);
              setEmployeeFilter('');
            }} className="mt-1.5 block w-full min-w-28 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-slate-800 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30">
              {yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Month
            <select value={selectedMonth} onChange={(event) => { const value = event.target.value; setSelectedMonth(value === 'all' ? 'all' : Number(value)); setEmployeeFilter(''); }} className="mt-1.5 block w-full min-w-32 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-slate-800 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30">
              <option value="all">All year</option>
              {monthOptions.map((month) => <option key={month} value={month}>{formatMonthName(month)}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Employee
            <select value={employeeFilter} onChange={(event) => setEmployeeFilter(event.target.value)} disabled={!canViewAll || !ownerOptions.length} className="mt-1.5 block w-full min-w-48 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-slate-800 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30 disabled:bg-slate-100 disabled:text-slate-500">
              <option value="">{canViewAll ? 'All employees' : 'My calls only'}</option>
              {canViewAll && ownerOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-slate-500"><CalendarDays className="h-4 w-4" /> Showing {rangeLabel}{!canViewAll ? ' · Your calls only' : ''}</div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return <article key={metric.label} className={`${cardClass} relative overflow-hidden`}>
            <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-medium text-slate-500">{metric.label}</p><p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{loading ? '—' : metric.value}</p></div><span className={`flex h-11 w-11 items-center justify-center rounded-xl ${metric.color}`}><Icon className="h-5 w-5" /></span></div>
            <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-teal-500 via-cyan-400 to-blue-500" />
          </article>;
        })}
      </div>

      <section className={cardClass}>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h3 className="flex items-center gap-2 font-semibold text-slate-900"><TrendingUp className="h-5 w-5 text-teal-700" />Call Volume Trend</h3><p className="mt-1 text-sm text-slate-500">{isYearView ? 'Monthly calls during the selected year' : 'Daily calls during the selected period'}</p></div><div className="rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800">{totalCalls.toLocaleString()} calls</div></div>
        {loading ? <div className="flex h-56 items-center justify-center text-sm text-slate-500">Loading call trend…</div> : timeline.length === 0 ? <div className="flex h-56 items-center justify-center text-sm text-slate-500">No call data for this period.</div> : <>
          <div className="-mx-1 overflow-x-auto pb-2">
            <div className="flex min-w-max items-end gap-1 border-b border-l border-slate-200 px-2 pt-5">
              {timeline.map((day) => {
                const height = day.count ? Math.max(4, (day.count / maxTrend) * 76) : 2;
                const label = isYearView ? formatShortMonth(day.key) : formatDayMonth(day.key);
                return <div key={day.key} className="flex w-12 shrink-0 flex-col items-center" title={`${label}: ${day.count} call${day.count === 1 ? '' : 's'}`}>
                  <div className="relative h-44 w-full">
                    <span className="absolute left-1/2 z-10 -translate-x-1/2 text-[10px] font-bold tabular-nums text-slate-800" style={{ bottom: `calc(${height}% + 3px)` }}>{day.count}</span>
                    <div className={`absolute bottom-0 left-1/2 w-6 -translate-x-1/2 rounded-t-sm ${day.count ? 'bg-teal-500' : 'bg-slate-200'}`} style={{ height: `${height}%` }} />
                  </div>
                  <span className="flex h-12 w-full items-center justify-center border-t border-slate-200"><span className={`inline-block whitespace-nowrap text-[10px] font-bold text-slate-800 ${isYearView ? '' : '-rotate-90'}`}>{label}</span></span>
                </div>;
              })}
            </div>
          </div>
          <div className="mt-8 flex items-center justify-between text-xs text-slate-500"><span>{isYearView ? formatMonthName(1) : formatDayMonth(range.startDate)}</span><span>{isYearView ? 'Calls per month' : 'Calls per day'}</span><span>{isYearView ? formatMonthName(12) : formatDayMonth(shiftDate(range.endDateExclusive, -1))}</span></div>
        </>}
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <BreakdownCard title="Type" icon={<PhoneCall className="h-4 w-4" />} rows={callTypes} emptyLabel={loading ? 'Loading…' : 'No calls in this period.'} />
        <BreakdownCard title="Call Reason" icon={<Activity className="h-4 w-4" />} rows={callReasons} emptyLabel={loading ? 'Loading…' : 'No calls in this period.'} />
        <section className={cardClass}>
          <div className="mb-5 flex items-center gap-2.5"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><Users className="h-4 w-4" /></span><h3 className="font-semibold text-slate-900">Employee</h3></div>
          {loading ? <p className="py-5 text-sm text-slate-500">Loading…</p> : employees.length === 0 ? <p className="py-5 text-sm text-slate-500">No calls in this period.</p> : <div className="space-y-3">{employees.map((employee, index) => <button type="button" key={employee.key} onClick={() => canViewAll && setEmployeeFilter(employee.key)} className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition ${canViewAll ? 'hover:bg-slate-50' : 'cursor-default'}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${index === 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>{index + 1}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700" title={employee.label}>{employee.label}</span>
            <span className="shrink-0 rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-bold tabular-nums text-teal-800">{employee.count.toLocaleString()}</span>
          </button>)}</div>}
          <p className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-3 text-xs text-slate-500"><Users className="h-3.5 w-3.5" /> Top 6 by call volume</p>
        </section>
      </div>
    </div>
  );
}
