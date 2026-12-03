// Funnel numbers per person for a period. Server-only. Used by the closer's counter
// strip and the end-of-day report; written so manager tools and dashboards can reuse it.
import { query } from './db.ts';
import { notTestLead } from './test-leads.ts';
import { addDaysToKey, dayKey, zonedToUtc } from './time.ts';

export type FunnelMetrics = {
  user_id: number;
  /** Call attempts logged by the person (each is a double dial by rule). */
  dials: number;
  /** Calls answered, and those long enough to count as a conversation. */
  connects: number;
  conversations: number;
  /** First appointments booked by the person in the period: as setter, or as closer from their own outbound. */
  sets_made: number;
  /** Appointments on the person's closer calendar in the period, cancelled ones excluded. */
  calls_scheduled: number;
  /** Calls the person held as closer in the period (by held_at, so a call pulled forward counts on the day it happened). */
  calls_held: number;
  /** Held calls where the person is the closer or the setter. */
  shows: number;
  no_shows: number;
  /** Held calls on which an offer was made. */
  offers_made: number;
  /** Sales where the person is the closer or the setter. */
  closes: number;
  revenue: number;
  self_generated_closes: number;
  referrals_asked: number;
  referrals_received: number;
};

// Test leads count for nothing: every count below leaves out the records of a lead marked is_test.
const REAL_C = notTestLead('c');
const REAL_A = notTestLead('a');
const REAL_S = notTestLead('s');
const REAL_R = notTestLead('r', 'customer_lead_id');

/**
 * One row per user id for the period [start, end). Pass instants; for a calendar day in
 * the team's zone use dayBounds(now, zone) or dayRange(key, zone) below.
 */
export async function funnelMetrics(userIds: readonly number[], start: Date, end: Date): Promise<Map<number, FunnelMetrics>> {
  const out = new Map<number, FunnelMetrics>();
  if (userIds.length === 0) return out;
  const { rows } = await query<FunnelMetrics>(
    `select u.id as user_id,
       (select count(*)::int from contact_attempts c where ${REAL_C} and c.user_id = u.id and c.channel = 'call' and c.at >= $2 and c.at < $3) as dials,
       (select count(*)::int from contact_attempts c where ${REAL_C} and c.user_id = u.id and c.channel = 'call' and c.outcome in ('connected', 'conversation') and c.at >= $2 and c.at < $3) as connects,
       (select count(*)::int from contact_attempts c where ${REAL_C} and c.user_id = u.id and c.channel = 'call' and c.outcome = 'conversation' and c.at >= $2 and c.at < $3) as conversations,
       (select count(*)::int from appointments a where ${REAL_A} and a.kind = 'first' and a.booked_at >= $2 and a.booked_at < $3
           and ((a.booked_by = 'setter' and a.setter_id = u.id) or (a.booked_by = 'closer' and a.closer_id = u.id))) as sets_made,
       (select count(*)::int from appointments a where ${REAL_A} and a.closer_id = u.id and a.status <> 'cancelled' and a.scheduled_at >= $2 and a.scheduled_at < $3) as calls_scheduled,
       (select count(*)::int from appointments a where ${REAL_A} and a.closer_id = u.id and a.status = 'held' and a.held_at >= $2 and a.held_at < $3) as calls_held,
       (select count(*)::int from appointments a where ${REAL_A} and (a.closer_id = u.id or a.setter_id = u.id) and a.status = 'held' and a.held_at >= $2 and a.held_at < $3) as shows,
       (select count(*)::int from appointments a where ${REAL_A} and (a.closer_id = u.id or a.setter_id = u.id) and a.status = 'no_show' and a.scheduled_at >= $2 and a.scheduled_at < $3) as no_shows,
       (select count(*)::int from appointments a where ${REAL_A} and a.closer_id = u.id and a.status = 'held' and a.offer_made and a.held_at >= $2 and a.held_at < $3) as offers_made,
       (select count(*)::int from sales s where ${REAL_S} and (s.closer_id = u.id or s.setter_id = u.id) and s.closed_at >= $2 and s.closed_at < $3) as closes,
       (select coalesce(sum(s.amount), 0)::float8 from sales s where ${REAL_S} and (s.closer_id = u.id or s.setter_id = u.id) and s.closed_at >= $2 and s.closed_at < $3) as revenue,
       (select count(*)::int from sales s where ${REAL_S} and s.closer_id = u.id and s.self_generated and s.closed_at >= $2 and s.closed_at < $3) as self_generated_closes,
       (select count(*)::int from referral_asks r where ${REAL_R} and r.closer_id = u.id and r.asked_at >= $2 and r.asked_at < $3) as referrals_asked,
       (select coalesce(sum(r.names_received), 0)::int from referral_asks r where ${REAL_R} and r.closer_id = u.id and r.asked_at >= $2 and r.asked_at < $3) as referrals_received
     from unnest($1::bigint[]) as u (id)`,
    [userIds, start, end],
  );
  for (const row of rows) out.set(row.user_id, row);
  return out;
}

/** The instants a YYYY-MM-DD day (or a run of `days` days from it) starts and ends in the zone. */
export function dayRange(key: string, zone: string, days = 1): { start: Date; end: Date } {
  return { start: zonedToUtc(`${key}T00:00`, zone) as Date, end: zonedToUtc(`${addDaysToKey(key, days)}T00:00`, zone) as Date };
}

/** One person's numbers for the calendar day containing `now` in the zone. */
export async function userDayMetrics(userId: number, zone: string, now: Date = new Date()): Promise<FunnelMetrics> {
  const { start, end } = dayRange(dayKey(now, zone), zone);
  return (await funnelMetrics([userId], start, end)).get(userId) as FunnelMetrics;
}

export type DayExtras = {
  /** The person's held calls tagged in the period, by outcome tag (as closer). */
  outcomes: { closed: number; next_meeting: number; pipeline: number; opted_out: number };
  /** The summed duration of the calls the person logged in the period, in seconds. */
  callSeconds: number;
};

/**
 * What the end-of-day report is prefilled with beyond the funnel counts: the day's calls by
 * outcome tag, and the logged call time the dial-time suggestion is built from. Test leads are left out.
 */
export async function userDayExtras(userId: number, start: Date, end: Date): Promise<DayExtras> {
  const { rows } = await query<{ closed: number; next_meeting: number; pipeline: number; opted_out: number; call_seconds: number }>(
    `select
       (select count(*)::int from appointments a where ${REAL_A} and a.closer_id = $1 and a.outcome = 'closed' and a.outcome_at >= $2 and a.outcome_at < $3) as closed,
       (select count(*)::int from appointments a where ${REAL_A} and a.closer_id = $1 and a.outcome = 'next_meeting' and a.outcome_at >= $2 and a.outcome_at < $3) as next_meeting,
       (select count(*)::int from appointments a where ${REAL_A} and a.closer_id = $1 and a.outcome = 'pipeline' and a.outcome_at >= $2 and a.outcome_at < $3) as pipeline,
       (select count(*)::int from appointments a where ${REAL_A} and a.closer_id = $1 and a.outcome = 'opted_out' and a.outcome_at >= $2 and a.outcome_at < $3) as opted_out,
       (select coalesce(sum(c.duration_seconds), 0)::int from contact_attempts c where ${REAL_C} and c.user_id = $1 and c.channel = 'call' and c.at >= $2 and c.at < $3) as call_seconds`,
    [userId, start, end],
  );
  const row = rows[0];
  return {
    outcomes: { closed: row?.closed ?? 0, next_meeting: row?.next_meeting ?? 0, pipeline: row?.pipeline ?? 0, opted_out: row?.opted_out ?? 0 },
    callSeconds: row?.call_seconds ?? 0,
  };
}
