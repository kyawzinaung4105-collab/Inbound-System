export type DateFilterMode = 'today' | 'all' | 'lastMonth' | 'date' | 'last7' | 'lastDays' | 'lastMonths';

export interface DateFilterState {
  mode: DateFilterMode;
  date: string;
  dayCount: number;
  monthCount: number;
}

export interface IsoDateRange {
  start: string;
  end: string;
  startDate: string;
  endDateExclusive: string;
}

export function todayInYangon(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Yangon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftDays(dateKey: string, amount: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function shiftMonths(dateKey: string, amount: number): string {
  const [year, month] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + amount, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function dayStartIso(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00+06:30`).toISOString();
}

export function getDateRange(filter: DateFilterState): IsoDateRange {
  const today = todayInYangon();
  let startDate: string;
  let endDateExclusive: string;
  switch (filter.mode) {
    case 'today':
      startDate = today;
      endDateExclusive = shiftDays(today, 1);
      break;
    case 'all':
      startDate = '1970-01-01';
      endDateExclusive = shiftDays(today, 1);
      break;
    case 'lastMonth':
      startDate = shiftMonths(today, -1);
      endDateExclusive = shiftMonths(today, 0);
      break;
    case 'date':
      startDate = filter.date || today;
      endDateExclusive = shiftDays(startDate, 1);
      break;
    case 'last7':
      startDate = shiftDays(today, -6);
      endDateExclusive = shiftDays(today, 1);
      break;
    case 'lastDays': {
      const count = Math.max(1, Math.floor(filter.dayCount) || 1);
      // For one day, show yesterday. For 2+ days, include today and the preceding days.
      startDate = count === 1 ? shiftDays(today, -1) : shiftDays(today, -(count - 1));
      endDateExclusive = count === 1 ? today : shiftDays(today, 1);
      break;
    }
    case 'lastMonths': {
      const count = Math.max(1, Math.floor(filter.monthCount) || 1);
      startDate = shiftMonths(today, -(count - 1));
      endDateExclusive = shiftMonths(today, 1);
      break;
    }
  }
  return {
    start: dayStartIso(startDate),
    end: dayStartIso(endDateExclusive),
    startDate,
    endDateExclusive,
  };
}

export function describeDateFilter(filter: DateFilterState): string {
  switch (filter.mode) {
    case 'today':
      return `Today: ${todayInYangon()}`;
    case 'all':
      return 'All records';
    case 'lastMonth':
      return 'Last month';
    case 'date':
      return `Date: ${filter.date || todayInYangon()}`;
    case 'last7':
      return 'Last 7 days';
    case 'lastDays':
      return `Last ${Math.max(1, filter.dayCount)} days`;
    case 'lastMonths':
      return `Last ${Math.max(1, filter.monthCount)} months`;
  }
}
