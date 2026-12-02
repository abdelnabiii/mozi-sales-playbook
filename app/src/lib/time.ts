// Dates are stored in UTC and shown in the team's time zone (setting `timezone`).
// Pure: pass the zone in. Get it with `getTimezone()` from settings.ts.

const LOCALE = 'en-GB';

export function isValidTimeZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat(LOCALE, { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function safeZone(zone: string | undefined): string {
  return zone && isValidTimeZone(zone) ? zone : 'UTC';
}

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

/** 3 Dec 2026 */
export function formatDate(value: Date | string | number, zone?: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: safeZone(zone),
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(toDate(value));
}

/** 14:05 */
export function formatTime(value: Date | string | number, zone?: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: safeZone(zone),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(toDate(value));
}

/** 3 Dec 2026, 14:05 */
export function formatDateTime(value: Date | string | number, zone?: string): string {
  return `${formatDate(value, zone)}, ${formatTime(value, zone)}`;
}

/** The calendar day in the team's zone as YYYY-MM-DD, for `date` columns such as daily_checklists.day. */
export function dayKey(value: Date | string | number, zone?: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeZone(zone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(toDate(value));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// ---------- calendar arithmetic in the team's zone ----------

const DAY_MS = 24 * 60 * 60 * 1000;

function keyToUtc(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Whole calendar days from `from` to `to` in the zone: 0 the same day, 1 the next day, negative when earlier. */
export function dayDiff(from: Date | string | number, to: Date | string | number, zone?: string): number {
  return Math.round((keyToUtc(dayKey(to, zone)) - keyToUtc(dayKey(from, zone))) / DAY_MS);
}

/** Add whole days to a YYYY-MM-DD key. */
export function addDaysToKey(key: string, days: number): string {
  return new Date(keyToUtc(key) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The wall-clock time in the zone as YYYY-MM-DDTHH:mm, the value a datetime-local input takes. */
export function toLocalInput(value: Date | string | number, zone?: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeZone(zone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(toDate(value));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/**
 * A wall-clock time in the zone (YYYY-MM-DDTHH:mm, as a datetime-local input sends it)
 * as an instant. Null when the text is not a real date and time.
 */
export function zonedToUtc(local: string, zone?: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(local.trim());
  if (!match) return null;
  const [y, mo, d, h, mi] = match.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(wall);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
  const asWall = (instant: number) => {
    const text = toLocalInput(instant, zone);
    return Date.UTC(
      Number(text.slice(0, 4)),
      Number(text.slice(5, 7)) - 1,
      Number(text.slice(8, 10)),
      Number(text.slice(11, 13)),
      Number(text.slice(14, 16)),
    );
  };
  // Two passes settle the offset on either side of a clock change.
  let instant = wall - (asWall(wall) - wall);
  instant = wall - (asWall(instant) - instant);
  return new Date(instant);
}

/** The instant the calendar day containing `value` starts in the zone. */
export function startOfDay(value: Date | string | number, zone?: string): Date {
  return zonedToUtc(`${dayKey(value, zone)}T00:00`, zone) as Date;
}

/** The instants today starts and ends (exclusive) in the zone, for "today" filters in SQL. */
export function dayBounds(value: Date | string | number, zone?: string): { start: Date; end: Date } {
  const key = dayKey(value, zone);
  return {
    start: zonedToUtc(`${key}T00:00`, zone) as Date,
    end: zonedToUtc(`${addDaysToKey(key, 1)}T00:00`, zone) as Date,
  };
}
