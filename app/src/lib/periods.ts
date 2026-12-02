// The periods the dashboards switch between, in the team's time zone. Pure.
import { addDaysToKey, dayKey, zonedToUtc } from './time.ts';

export const PERIODS = ['today', 'this_week', 'last_week', 'this_month'] as const;
export type PeriodKey = (typeof PERIODS)[number];
export const PERIOD_LABELS: Record<PeriodKey, string> = { today: 'Today', this_week: 'This week', last_week: 'Last week', this_month: 'This month' };
export const isPeriod = (value: unknown): value is PeriodKey => typeof value === 'string' && (PERIODS as readonly string[]).includes(value);

export type Range = { start: Date; end: Date };
export type PeriodRange = Range & {
  key: PeriodKey;
  /** The period before it, of the same kind, for "against last period". */
  previous: Range;
  previousLabel: string;
  /** Which stored target applies to a count in this period. */
  targetPeriod: 'day' | 'week' | 'month';
  /** True while the period has not ended, so a count is still growing. */
  running: boolean;
};

const at = (key: string, zone: string) => zonedToUtc(`${key}T00:00`, zone) as Date;

/** The Monday of the week containing a YYYY-MM-DD key. */
export function weekStartKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDaysToKey(key, -((weekday + 6) % 7));
}

const monthStartKey = (key: string) => `${key.slice(0, 7)}-01`;

/** The first day of the month `months` away from the month of `key` (negative for earlier). */
export function addMonthsToKey(key: string, months: number): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 10);
}

export function periodRange(key: PeriodKey, now: Date, zone: string): PeriodRange {
  const today = dayKey(now, zone);
  if (key === 'today') {
    return {
      key, start: at(today, zone), end: at(addDaysToKey(today, 1), zone),
      previous: { start: at(addDaysToKey(today, -1), zone), end: at(today, zone) },
      previousLabel: 'yesterday', targetPeriod: 'day', running: true,
    };
  }
  if (key === 'this_month') {
    const first = monthStartKey(today);
    return {
      key, start: at(first, zone), end: at(addMonthsToKey(first, 1), zone),
      previous: { start: at(addMonthsToKey(first, -1), zone), end: at(first, zone) },
      previousLabel: 'last month', targetPeriod: 'month', running: true,
    };
  }
  const monday = key === 'this_week' ? weekStartKey(today) : addDaysToKey(weekStartKey(today), -7);
  return {
    key, start: at(monday, zone), end: at(addDaysToKey(monday, 7), zone),
    previous: { start: at(addDaysToKey(monday, -7), zone), end: at(monday, zone) },
    previousLabel: 'the week before', targetPeriod: 'week', running: key === 'this_week',
  };
}

export type Bucket = Range & { key: string };

/** The last `n` weeks, oldest first, ending with the current week. Keys are the Monday of each week. */
export function lastWeeks(now: Date, zone: string, n: number): Bucket[] {
  const monday = weekStartKey(dayKey(now, zone));
  return Array.from({ length: n }, (_, i) => {
    const key = addDaysToKey(monday, -7 * (n - 1 - i));
    return { key, start: at(key, zone), end: at(addDaysToKey(key, 7), zone) };
  });
}

/** The last `n` calendar months, oldest first, ending with the current month. Keys are YYYY-MM. */
export function lastMonths(now: Date, zone: string, n: number): Bucket[] {
  const first = monthStartKey(dayKey(now, zone));
  return Array.from({ length: n }, (_, i) => {
    const key = addMonthsToKey(first, -(n - 1 - i));
    return { key: key.slice(0, 7), start: at(key, zone), end: at(addMonthsToKey(key, 1), zone) };
  });
}

/** The last `n` days, oldest first, ending with today. Keys are YYYY-MM-DD. */
export function lastDays(now: Date, zone: string, n: number): Bucket[] {
  const today = dayKey(now, zone);
  return Array.from({ length: n }, (_, i) => {
    const key = addDaysToKey(today, -(n - 1 - i));
    return { key, start: at(key, zone), end: at(addDaysToKey(key, 1), zone) };
  });
}
