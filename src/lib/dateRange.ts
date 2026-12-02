export type DateFilterMode = 'today' | 'latest' | 'date' | 'last7' | 'lastDays' | 'lastMonths';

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

export function yangonDateFromTimestamp(timestamp: string | null | undefined): string | null {
  if (!timestamp) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Yangon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(timestamp));
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftDays(dateKey: string, amount: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function shiftMonthsClamped(dateKey: string, amount: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const targetMonth = new Date(Date.UTC(year, month - 1 + amount, 1));
  const targetYear = targetMonth.getUTCFullYear();
  const targetMonthNumber = targetMonth.getUTCMonth();
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthNumber + 1, 0)).getUTCDate();
  const targetDay = Math.min(day, lastDayOfTargetMonth);
  return `${targetYear}-${String(targetMonthNumber + 1).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}

function dayStartIso(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00+06:30`).toISOString();
}

export function getDateRange(filter: DateFilterState, latestDate?: string | null): IsoDateRange {
  const today = todayInYangon();
  let startDate: string;
  let endDateExclusive: string;

  switch (filter.mode) {
    case 'today':
      startDate = today;
      endDateExclusive = shiftDays(today, 1);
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
      startDate = shiftDays(today, -(count - 1));
      endDateExclusive = shiftDays(today, 1);
      break;
    }
    case 'lastMonths': {
      const count = Math.max(1, Math.floor(filter.monthCount) || 1);
      startDate = shiftMonthsClamped(today, -count);
      endDateExclusive = shiftDays(today, 1);
      break;
    }
    case 'latest':
    default:
      startDate = latestDate || today;
      endDateExclusive = shiftDays(startDate, 1);
      break;
  }

  return {
    start: dayStartIso(startDate),
    end: dayStartIso(endDateExclusive),
    startDate,
    endDateExclusive,
  };
}

export function formatYangonDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Yangon',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function describeDateFilter(filter: DateFilterState, latestDate?: string | null): string {
  switch (filter.mode) {
    case 'today':
      return `Today: ${todayInYangon()}`;
    case 'date':
      return `Date: ${filter.date || todayInYangon()}`;
    case 'last7':
      return 'Last 7 days';
    case 'lastDays':
      return `Last ${Math.max(1, filter.dayCount)} days`;
    case 'lastMonths':
      return `Last ${Math.max(1, filter.monthCount)} months`;
    case 'latest':
    default:
      return latestDate ? `Latest day: ${latestDate}` : 'Latest day';
  }
}
