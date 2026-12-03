// Leads: the vocabulary, input clean-up and the one access rule. Pure: no
// database or framework imports, so pages, actions and tests all share it.
import { hasRole } from './roles.ts';

export const LEAD_SOURCES = ['opt_in', 'cold_list', 'referral', 'walk_in', 'import'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const SOURCE_LABELS: Record<LeadSource, string> = {
  opt_in: 'Opt-in',
  cold_list: 'Cold list',
  referral: 'Referral',
  walk_in: 'Walk-in',
  import: 'Import',
};

export const LEAD_STATUSES = ['new', 'working', 'set', 'won', 'lost', 'pipeline', 'unqualified', 'opted_out'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  working: 'Working',
  set: 'Set',
  won: 'Won',
  lost: 'Lost',
  pipeline: 'Pipeline',
  unqualified: 'Unqualified',
  opted_out: 'Opted out',
};
export const STATUS_TONES: Record<LeadStatus, 'neutral' | 'accent' | 'good' | 'warn' | 'bad'> = {
  new: 'accent',
  working: 'neutral',
  set: 'good',
  won: 'good',
  lost: 'bad',
  pipeline: 'warn',
  unqualified: 'neutral',
  opted_out: 'bad',
};
/** Statuses a person may choose by hand. `set`, `won` and `opted_out` are reached by booking, closing and opting out. */
export const MANUAL_STATUSES: readonly LeadStatus[] = ['new', 'working', 'pipeline', 'unqualified', 'lost'];

export const TIERS = ['1', '2', '3'] as const;
export type Tier = (typeof TIERS)[number];
/** The one wording for the lead grade everywhere: the field is "Lead tier", a value is "Tier 2", none is "No tier". */
export const TIER_FIELD_LABEL = 'Lead tier';
export const NO_TIER_LABEL = 'No tier';
export const tierLabel = (tier: string | null | undefined): string => (tier ? `Tier ${tier}` : NO_TIER_LABEL);

export const ATTEMPT_CHANNELS = ['call', 'text', 'email'] as const;
export type AttemptChannel = (typeof ATTEMPT_CHANNELS)[number];
export const CHANNEL_LABELS: Record<AttemptChannel, string> = { call: 'Call', text: 'Text', email: 'Email' };
export const ATTEMPT_OUTCOMES = ['no_answer', 'connected', 'conversation', 'wrong_number', 'opted_out', 'sent'] as const;
export type AttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];
export const OUTCOME_LABELS: Record<AttemptOutcome, string> = {
  no_answer: 'No answer',
  connected: 'Connected',
  conversation: 'Conversation',
  wrong_number: 'Wrong number',
  opted_out: 'Opted out',
  sent: 'Sent',
};
/** The outcomes that make sense for each channel. */
export const OUTCOMES_BY_CHANNEL: Record<AttemptChannel, readonly AttemptOutcome[]> = {
  call: ['no_answer', 'connected', 'conversation', 'wrong_number', 'opted_out'],
  text: ['sent', 'opted_out'],
  email: ['sent', 'opted_out'],
};

/**
 * The outcome to store for an attempt. A call that lasted at least
 * `conversationMinSeconds` is a conversation whatever was chosen; a shorter
 * call cannot be one. Calls with no one on the line keep their outcome.
 */
export function resolveOutcome(
  channel: AttemptChannel,
  chosen: AttemptOutcome,
  durationSeconds: number | null,
  conversationMinSeconds: number,
): AttemptOutcome {
  if (channel !== 'call') return chosen === 'opted_out' ? 'opted_out' : 'sent';
  if (chosen === 'opted_out' || chosen === 'wrong_number') return chosen;
  const long = durationSeconds !== null && durationSeconds >= conversationMinSeconds;
  if (long) return 'conversation';
  if (chosen === 'conversation') return 'connected';
  return chosen;
}

// ---------- input clean-up ----------

export function cleanEmail(value: string | null | undefined): string | null {
  const email = (value ?? '').trim().toLowerCase();
  return email === '' ? null : email;
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Digits with an optional leading +, for comparing two phone numbers. Null when there are no digits. */
export function normalisePhone(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  const digits = text.replace(/\D/g, '');
  if (digits === '') return null;
  return (text.startsWith('+') ? '+' : '') + digits;
}

/** Digits only: the key two phone numbers are compared by when looking for duplicates. */
export function phoneKey(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits === '' ? null : digits;
}

export function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return value.length <= 40 && digits.length >= 6 && digits.length <= 15 && /^[\d\s()+\-./x]+$/i.test(value.trim());
}

/** '2', 'Tier 2', 'tier-2' -> '2'. '' -> null. Anything else -> undefined (invalid). */
export function parseTier(value: string | null | undefined): Tier | null | undefined {
  const text = (value ?? '').trim().toLowerCase();
  if (text === '') return null;
  const match = /^(?:tier[\s\-_]*)?([123])$/.exec(text);
  return match ? (match[1] as Tier) : undefined;
}

/** 'Opt-in', 'cold list', 'walk in' -> the stored value. '' -> null. Anything else -> undefined. */
export function parseSource(value: string | null | undefined): LeadSource | null | undefined {
  const text = (value ?? '').trim().toLowerCase().replace(/[\s\-]+/g, '_');
  if (text === '') return null;
  if (text === 'optin') return 'opt_in';
  if (text === 'walkin') return 'walk_in';
  if (text === 'cold') return 'cold_list';
  return (LEAD_SOURCES as readonly string[]).includes(text) ? (text as LeadSource) : undefined;
}

// ---------- access ----------

export type AccessUser = { id: number; roles: readonly string[] };

/** What the access rule needs to know about a lead. The manager ids are those of its setter and closer. */
export type LeadOwnership = {
  setter_id: number | null;
  closer_id: number | null;
  status: string;
  setter_manager_id?: number | null;
  closer_manager_id?: number | null;
};

/**
 * The SQL condition limiting leads to what this user may see, to AND into a
 * WHERE clause, with its parameters:
 *
 *   const access = leadAccess(user, { alias: 'l', firstParam: params.length + 1 });
 *   query(`select ... from leads l where ${access.sql} and l.status = $1`, [...params, ...access.params])
 *
 * - top management: every lead
 * - manager: leads whose setter or closer reports to them (or is them), and leads with no owner
 * - setter or closer: leads where they are the setter or the closer; setters also see new leads with no setter
 * - anyone else: nothing
 *
 * The closer lead pool does not widen this rule. A closer never sees a pool lead: "take next lead"
 * (closer-pool-data.ts) makes them the closer of one lead, and they then see it as its owner.
 */
export function leadAccess(
  user: AccessUser,
  options: { alias?: string; firstParam?: number } = {},
): { sql: string; params: unknown[] } {
  const a = options.alias ?? 'l';
  const p = `$${options.firstParam ?? 1}`;
  if (hasRole(user, 'exec')) return { sql: 'true', params: [] };
  const parts: string[] = [];
  if (hasRole(user, 'manager')) {
    parts.push(`(${a}.setter_id is null and ${a}.closer_id is null)`);
    parts.push(
      `exists (select 1 from users team where team.id in (${a}.setter_id, ${a}.closer_id) and (team.manager_id = ${p}::bigint or team.id = ${p}::bigint))`,
    );
  }
  if (hasRole(user, 'setter', 'closer')) {
    parts.push(`${a}.setter_id = ${p}::bigint`, `${a}.closer_id = ${p}::bigint`);
  }
  if (hasRole(user, 'setter')) parts.push(`(${a}.setter_id is null and ${a}.status = 'new')`);
  if (parts.length === 0) return { sql: 'false', params: [] };
  return { sql: `(${parts.join(' or ')})`, params: [user.id] };
}

/** The same rule for one loaded lead. Pass the lead with its setter's and closer's manager ids. */
export function canAccessLead(user: AccessUser | null | undefined, lead: LeadOwnership | null | undefined): boolean {
  if (!user || !lead) return false;
  if (hasRole(user, 'exec')) return true;
  if (hasRole(user, 'manager')) {
    if (lead.setter_id === null && lead.closer_id === null) return true;
    if (lead.setter_id === user.id || lead.closer_id === user.id) return true;
    if (lead.setter_id !== null && lead.setter_manager_id === user.id) return true;
    if (lead.closer_id !== null && lead.closer_manager_id === user.id) return true;
  }
  if (hasRole(user, 'setter', 'closer')) {
    if (lead.setter_id === user.id || lead.closer_id === user.id) return true;
  }
  if (hasRole(user, 'setter') && lead.setter_id === null && lead.status === 'new') return true;
  return false;
}
