// The contact cadence for a new lead (playbook chapter 03). Pure: pass in the
// lead, its attempts, the keys of messages already sent, the cadence settings,
// the team's time zone and "now".
import type { Cadence } from './settings.ts';
import { dayDiff, dayKey } from './time.ts';

/** Leads in these statuses are still being worked by a setter; every other status is out of the cadence. */
export const CADENCE_STATUSES: readonly string[] = ['new', 'working'];

export type CadenceLead = {
  status: string;
  do_not_contact: boolean;
  opted_in_at: Date | string | null;
  created_at: Date | string;
  /** When given as null or '', messages on that channel are never due. */
  email?: string | null;
  phone?: string | null;
};

/** Only `channel` and `at` matter. One row is one attempt, however many dials it contained. */
export type CadenceAttempt = { channel: string; at: Date | string };

export type MessageDue = {
  /** The message_log.template_key written when the rep marks it sent. */
  key: string;
  channel: 'text' | 'email';
  /** Cadence day the message belongs to; 0 for the text sent on opt-in. */
  day: number;
  label: string;
};

export type CadenceState = 'inactive' | 'due' | 'overdue' | 'waiting' | 'finished';

export type CadenceStatus = {
  /** False for opted-out, do-not-contact and leads no longer with a setter (set, won, lost and so on). */
  active: boolean;
  state: CadenceState;
  /** When the cadence started: the opt-in time, or the creation time for leads that did not opt in. */
  startedAt: Date;
  /** 1 on the day the cadence started, counted in calendar days in the team's zone. */
  day: number;
  /** The number of days the cadence runs. */
  days: number;
  callsToday: number;
  /** Call attempts the cadence asks for today; 0 once the last cadence day has passed. */
  callsDueToday: number;
  callsRemainingToday: number;
  callsMade: number;
  callsTotal: number;
  /** A call attempt or a message is due today and has not been done. */
  dueNow: boolean;
  /** Nothing is due today, but call attempts from earlier days were missed. */
  overdue: boolean;
  /** Every call attempt in the cadence has been made. */
  finished: boolean;
  messagesDue: MessageDue[];
};

export const OPT_IN_TEXT_KEY = 'opt_in_text';
export const messageKey = (day: number, channel: 'text' | 'email') => `day${day}_${channel}`;

/** Every message key the cadence can ask for, for validating a "mark as sent". */
export function cadenceMessageKeys(cadence: Cadence): string[] {
  return [
    ...(cadence.textOnOptIn ? [OPT_IN_TEXT_KEY] : []),
    ...cadence.emailDays.map((d) => messageKey(d, 'email')),
    ...cadence.textDays.map((d) => messageKey(d, 'text')),
  ];
}

export function isInCadence(lead: Pick<CadenceLead, 'status' | 'do_not_contact'>): boolean {
  return !lead.do_not_contact && lead.status !== 'opted_out' && CADENCE_STATUSES.includes(lead.status);
}

export function cadenceStatus(input: {
  lead: CadenceLead;
  attempts: readonly CadenceAttempt[];
  /** message_log.template_key values already recorded for this lead. */
  sentKeys?: readonly string[];
  cadence: Cadence;
  zone: string;
  now: Date;
}): CadenceStatus {
  const { lead, attempts, cadence, zone, now } = input;
  const sent = new Set(input.sentKeys ?? []);
  const startedAt = new Date(lead.opted_in_at ?? lead.created_at);
  const day = Math.max(1, dayDiff(startedAt, now, zone) + 1);
  const today = dayKey(now, zone);
  const calls = attempts.filter((a) => a.channel === 'call');
  const callsMade = calls.length;
  const callsToday = calls.filter((a) => dayKey(a.at, zone) === today).length;
  const inWindow = day <= cadence.days;
  const callsDueToday = inWindow ? cadence.callsPerDay[day - 1] : 0;

  const base = {
    startedAt,
    day,
    days: cadence.days,
    callsToday,
    callsDueToday,
    callsMade,
    callsTotal: cadence.totalCalls,
  };

  if (!isInCadence(lead)) {
    return {
      ...base,
      active: false,
      state: 'inactive',
      callsRemainingToday: 0,
      dueNow: false,
      overdue: false,
      finished: false,
      messagesDue: [],
    };
  }

  const finished = callsMade >= cadence.totalCalls;
  const callsRemainingToday = finished
    ? 0
    : Math.max(0, Math.min(callsDueToday - callsToday, cadence.totalCalls - callsMade));

  const messagesDue: MessageDue[] = [];
  if (!finished && inWindow) {
    const canText = lead.phone === undefined || Boolean(lead.phone?.trim());
    const canEmail = lead.email === undefined || Boolean(lead.email?.trim());
    const add = (key: string, channel: 'text' | 'email', messageDay: number, label: string) => {
      if (!sent.has(key)) messagesDue.push({ key, channel, day: messageDay, label });
    };
    // The text on opt-in belongs to the moment of opt-in, so it is only asked for on day 1.
    if (cadence.textOnOptIn && lead.opted_in_at && day === 1 && canText) {
      add(OPT_IN_TEXT_KEY, 'text', 0, 'Text on opt-in');
    }
    if (cadence.emailDays.includes(day) && canEmail) add(messageKey(day, 'email'), 'email', day, `Day ${day} email`);
    if (cadence.textDays.includes(day) && canText) add(messageKey(day, 'text'), 'text', day, `Day ${day} text`);
  }

  const dueNow = callsRemainingToday > 0 || messagesDue.length > 0;
  const expectedByNow = cadence.callsPerDay.slice(0, Math.min(day, cadence.days)).reduce((sum, n) => sum + n, 0);
  const overdue = !finished && !dueNow && callsMade < expectedByNow;
  const state: CadenceState = finished ? 'finished' : dueNow ? 'due' : overdue ? 'overdue' : 'waiting';

  return { ...base, active: true, state, callsRemainingToday, dueNow, overdue, finished, messagesDue };
}
