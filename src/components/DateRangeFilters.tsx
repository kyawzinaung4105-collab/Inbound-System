import type { DateFilterState } from '@/lib/dateRange';

const selectCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40';
const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40';
const labelCls = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500';

export default function DateRangeFilters({
  filter,
  onChange,
  onSearch,
  loading,
  searchLabel,
  showAll = false,
}: {
  filter: DateFilterState;
  onChange: (next: DateFilterState) => void;
  onSearch: () => void;
  loading: boolean;
  searchLabel: string;
  showAll?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(190px,1.2fr)_minmax(180px,1fr)_auto] sm:items-end">
        <div>
          <label className={labelCls} htmlFor="history-date-mode">Date range</label>
          <select
            id="history-date-mode"
            className={selectCls}
            value={filter.mode}
            onChange={(event) => onChange({ ...filter, mode: event.target.value as DateFilterState['mode'] })}
          >
            <option value="today">Today</option>
            {showAll && <option value="all">All</option>}
            <option value="lastMonth">Last Month</option>
            <option value="date">Specific date</option>
            <option value="last7">Last 7 days</option>
            <option value="lastDays">Last X days</option>
            <option value="lastMonths">Last X months</option>
          </select>
        </div>

        {filter.mode === 'date' && (
          <div>
            <label className={labelCls} htmlFor="history-specific-date">Choose date</label>
            <input
              id="history-specific-date"
              type="date"
              className={inputCls}
              value={filter.date}
              onChange={(event) => onChange({ ...filter, date: event.target.value })}
            />
          </div>
        )}

        {filter.mode === 'lastDays' && (
          <div>
            <label className={labelCls} htmlFor="history-day-count">Number of days</label>
            <input
              id="history-day-count"
              type="number"
              min={1}
              max={3650}
              className={inputCls}
              value={filter.dayCount}
              onChange={(event) => onChange({ ...filter, dayCount: Math.min(3650, Math.max(1, Number(event.target.value) || 1)) })}
            />
          </div>
        )}

        {filter.mode === 'lastMonths' && (
          <div>
            <label className={labelCls} htmlFor="history-month-count">Number of months</label>
            <input
              id="history-month-count"
              type="number"
              min={1}
              max={120}
              className={inputCls}
              value={filter.monthCount}
              onChange={(event) => onChange({ ...filter, monthCount: Math.min(120, Math.max(1, Number(event.target.value) || 1)) })}
            />
          </div>
        )}

        <button
          type="button"
          onClick={onSearch}
          disabled={loading}
          className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? 'Searching...' : searchLabel}
        </button>
      </div>

      {filter.mode === 'today' && <p className="mt-3 text-xs text-slate-500">Showing only records created today in Myanmar time. If nobody has entered a call today, the result will be blank.</p>}
      {filter.mode === 'all' && <p className="mt-3 text-xs text-slate-500">Showing all available records. User accounts only see their own records.</p>}
      {filter.mode === 'lastMonth' && <p className="mt-3 text-xs text-slate-500">Shows the complete previous calendar month.</p>}
      {filter.mode === 'last7' && <p className="mt-3 text-xs text-slate-500">Includes today and the previous six calendar days in Myanmar time.</p>}
      {filter.mode === 'lastDays' && <p className="mt-3 text-xs text-slate-500">1 means yesterday; 2 or more includes today and the preceding days.</p>}
      {filter.mode === 'lastMonths' && <p className="mt-3 text-xs text-slate-500">Includes the current month and the preceding {Math.max(0, filter.monthCount - 1)} calendar month{filter.monthCount === 2 ? '' : 's'}.</p>}
    </div>
  );
}
