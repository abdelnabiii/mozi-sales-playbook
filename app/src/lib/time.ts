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
