// Settings: placeholders and configuration, stored as text in the `settings` table.
// The parsers are pure and tested; the getters read through a short in-process cache.
import { query } from './db.ts';
import { isValidTimeZone } from './time.ts';

/** Placeholders filled once for the whole team. Others, such as [REP NAME], are filled per situation. */
export const PLACEHOLDER_KEYS = ['COMPANY', 'PRODUCT', 'BUYER', 'PRICE', 'RESULT', 'PROBLEM', 'DELIVERY LEAD'] as const;
export type PlaceholderKey = (typeof PLACEHOLDER_KEYS)[number];

export const PLACEHOLDER_HELP: Record<PlaceholderKey, string> = {
  COMPANY: "The selling organisation's name",
  PRODUCT: 'The offer being sold',
  BUYER: 'The buyer type, used where a template describes a group',
  PRICE: 'The price as it is stated to the buyer',
  RESULT: 'The outcome the buyer wants and the offer delivers',
  PROBLEM: 'The problem the buyer describes, in their words',
  'DELIVERY LEAD': 'The person or team who delivers the offer after the sale',
};

/** Defaults. Each one flagged `sourceFigure` is the source team's figure and is labelled so in settings. */
export const SETTING_DEFAULTS = {
  'cadence.calls_per_day': { value: '3,2,1,1', sourceFigure: true },
  'cadence.text_on_opt_in': { value: 'true', sourceFigure: true },
  'cadence.email_days': { value: '1,3', sourceFigure: true },
  'cadence.text_days': { value: '1,3', sourceFigure: true },
  booking_max_days: { value: '4', sourceFigure: true },
  conversation_min_seconds: { value: '180', sourceFigure: true },
  pipeline_days: { value: '60', sourceFigure: true },
  timezone: { value: 'UTC', sourceFigure: false },
  // Closer workspace (playbook chapter 06). The two empty ones have no figure in the source.
  reengage_after_days: { value: '14', sourceFigure: true },
  closer_max_scheduled_per_day: { value: '20', sourceFigure: true },
  confirm_no_reply_hours: { value: '12', sourceFigure: true },
  confirm_request_hours_before: { value: '24', sourceFigure: true },
  confirm_cancel_hours_before: { value: '12', sourceFigure: true },
  confirm_reminder_hours_before: { value: '1', sourceFigure: true },
  noshow_daily_days: { value: '7', sourceFigure: true },
  noshow_direct_days: { value: '14', sourceFigure: true },
  noshow_week2_contacts: { value: '', sourceFigure: false },
  nurture_proof_days_before: { value: '3', sourceFigure: true },
  reengage_interval_days: { value: '', sourceFigure: false },
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type NumberSettingKey =
  | 'booking_max_days'
  | 'conversation_min_seconds'
  | 'pipeline_days'
  | 'reengage_after_days'
  | 'closer_max_scheduled_per_day';

/** The timings the closer's message sequences run to (sequences.ts). Null means "no figure set". */
export type SequenceSettings = {
  /** T5: hours after booking with no reply. */
  noReplyHours: number;
  /** T6: hours before the call at which an unconfirmed buyer is asked to confirm. */
  requestHoursBefore: number;
  /** T7: hours before the call at which an unconfirmed slot is cancelled and rebooked. */
  cancelHoursBefore: number;
  /** T10: hours before the call for the short reminder. */
  reminderHoursBefore: number;
  /** No-show: days after the missed call with one call and one text each day. */
  noShowDailyDays: number;
  /** No-show: days of direct requests before the buyer moves to re-engagement. */
  noShowDirectDays: number;
  /** No-show: contacts in the lighter second period. The source gives no figure. */
  noShowWeek2Contacts: number | null;
  /** Nurture step 3: days before the next meeting. */
  nurtureProofDaysBefore: number;
  /** Pipeline: days since the last call after which re-engagement starts. */
  reengageAfterDays: number;
  /** Days between re-engagement steps. The source gives no figure. */
  reengageIntervalDays: number | null;
};

/** Where a lead form or advertising tool posts new leads. The route itself belongs to the leads module. */
export const INTAKE_PATH = '/api/intake';

export type Cadence = {
  /** Call attempts on day 1, day 2 and so on. The length is the number of days. */
  callsPerDay: number[];
  /** Send one text as soon as the lead opts in. */
  textOnOptIn: boolean;
  /** Days (1-based) on which an email is due. */
  emailDays: number[];
  /** Days (1-based) on which a text is due. */
  textDays: number[];
  /** Total call attempts across the cadence. */
  totalCalls: number;
  days: number;
};

// ---------- pure parsing ----------

/** '3, 2,1' -> [3, 2, 1]. Returns null when any item is not a whole number of zero or more. */
export function parseIntList(value: string | null | undefined): number[] | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (trimmed === '') return [];
  const out: number[] = [];
  for (const part of trimmed.split(',')) {
    const item = part.trim();
    if (!/^\d{1,6}$/.test(item)) return null;
    out.push(Number(item));
  }
  return out;
}

export function parseBool(value: string | null | undefined, fallback: boolean): boolean {
  if (value == null) return fallback;
  const v = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return fallback;
}

/** A whole number of zero or more, or the fallback when the stored text is missing or malformed. */
export function parseCount(value: string | null | undefined, fallback: number): number {
  if (value == null) return fallback;
  const v = value.trim();
  if (!/^\d{1,9}$/.test(v)) return fallback;
  return Number(v);
}

/** A whole number of zero or more, or null when the stored text is empty or malformed (no figure set). */
export function parseOptionalCount(value: string | null | undefined): number | null {
  if (value == null) return null;
  const v = value.trim();
  if (!/^\d{1,9}$/.test(v)) return null;
  return Number(v);
}

/** Build the sequence timings from raw settings, falling back to the defaults. */
export function parseSequenceSettings(raw: Record<string, string | undefined>): SequenceSettings {
  const num = (key: SettingKey) => parseCount(raw[key], Number(SETTING_DEFAULTS[key].value));
  return {
    noReplyHours: num('confirm_no_reply_hours'),
    requestHoursBefore: num('confirm_request_hours_before'),
    cancelHoursBefore: num('confirm_cancel_hours_before'),
    reminderHoursBefore: num('confirm_reminder_hours_before'),
    noShowDailyDays: num('noshow_daily_days'),
    noShowDirectDays: num('noshow_direct_days'),
    noShowWeek2Contacts: parseOptionalCount(raw.noshow_week2_contacts),
    nurtureProofDaysBefore: num('nurture_proof_days_before'),
    reengageAfterDays: num('reengage_after_days'),
    reengageIntervalDays: parseOptionalCount(raw.reengage_interval_days),
  };
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

/** Build the cadence from raw settings, falling back to the defaults for anything missing or malformed. */
export function parseCadence(raw: Record<string, string | undefined>): Cadence {
  const fallbackCalls = parseIntList(SETTING_DEFAULTS['cadence.calls_per_day'].value) as number[];
  const parsedCalls = parseIntList(raw['cadence.calls_per_day']);
  const callsPerDay = parsedCalls && parsedCalls.length > 0 ? parsedCalls : fallbackCalls;
  const days = callsPerDay.length;
  const dayList = (key: 'cadence.email_days' | 'cadence.text_days') => {
    const parsed = parseIntList(raw[key]) ?? (parseIntList(SETTING_DEFAULTS[key].value) as number[]);
    return uniqueSorted(parsed.filter((d) => d >= 1 && d <= days));
  };
  return {
    callsPerDay,
    textOnOptIn: parseBool(raw['cadence.text_on_opt_in'], true),
    emailDays: dayList('cadence.email_days'),
    textDays: dayList('cadence.text_days'),
    totalCalls: callsPerDay.reduce((sum, n) => sum + n, 0),
    days,
  };
}

/** Pick the placeholder values out of raw settings: { PRODUCT: '...', ... }. Unset ones are ''. */
export function parsePlaceholders(raw: Record<string, string | undefined>): Record<PlaceholderKey, string> {
  const out = {} as Record<PlaceholderKey, string>;
  for (const key of PLACEHOLDER_KEYS) out[key] = (raw[`placeholder.${key}`] ?? '').trim();
  return out;
}

export function parseTimezone(value: string | null | undefined): string {
  const zone = (value ?? '').trim();
  return isValidTimeZone(zone) ? zone : 'UTC';
}

// ---------- database access with a short cache ----------

const CACHE_MS = 10_000;
type Cache = { at: number; values: Record<string, string> } | null;
type GlobalWithCache = typeof globalThis & { __salesSettingsCache?: Cache };
const globalForCache = globalThis as GlobalWithCache;

export function clearSettingsCache(): void {
  globalForCache.__salesSettingsCache = null;
}

/** Every setting as key -> value. Cached in process for a few seconds. */
export async function getAllSettings(): Promise<Record<string, string>> {
  const cached = globalForCache.__salesSettingsCache;
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.values;
  // Keys under `secret.` hold server-only keys (the public form token key). They are never read
  // here, so no settings screen, page or client component can be handed one by accident.
  const { rows } = await query<{ key: string; value: string }>(`select key, value from settings where key not like 'secret.%'`);
  const values: Record<string, string> = {};
  for (const row of rows) values[row.key] = row.value;
  globalForCache.__salesSettingsCache = { at: Date.now(), values };
  return values;
}

export async function getSetting(key: string): Promise<string | undefined> {
  return (await getAllSettings())[key];
}

/** Insert or update several settings at once. The caller checks the role and validates. */
export async function setSettings(entries: Record<string, string>): Promise<void> {
  const keys = Object.keys(entries);
  if (keys.length === 0) return;
  if (keys.some((key) => key.startsWith('secret.'))) throw new Error('Server-only keys are not written through settings.');
  await query(
    `insert into settings (key, value, updated_at)
     select k, v, now() from unnest($1::text[], $2::text[]) as t (k, v)
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [keys, keys.map((k) => entries[k])],
  );
  clearSettingsCache();
}

export function setSetting(key: string, value: string): Promise<void> {
  return setSettings({ [key]: value });
}

/** Team placeholder values, for content rendering. */
export async function placeholders(): Promise<Record<PlaceholderKey, string>> {
  return parsePlaceholders(await getAllSettings());
}

export async function getCadence(): Promise<Cadence> {
  return parseCadence(await getAllSettings());
}

export async function getSequenceSettings(): Promise<SequenceSettings> {
  return parseSequenceSettings(await getAllSettings());
}

/** booking_max_days, conversation_min_seconds, pipeline_days, reengage_after_days or closer_max_scheduled_per_day. */
export async function getNumber(key: NumberSettingKey): Promise<number> {
  const fallback = Number(SETTING_DEFAULTS[key].value);
  return parseCount((await getAllSettings())[key], fallback);
}

export async function getTimezone(): Promise<string> {
  return parseTimezone((await getAllSettings()).timezone);
}

export async function getIntakeToken(): Promise<string> {
  return (await getAllSettings()).intake_token ?? '';
}
