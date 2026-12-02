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
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type NumberSettingKey = 'booking_max_days' | 'conversation_min_seconds' | 'pipeline_days';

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
  const { rows } = await query<{ key: string; value: string }>('select key, value from settings');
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

/** booking_max_days, conversation_min_seconds or pipeline_days. */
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
