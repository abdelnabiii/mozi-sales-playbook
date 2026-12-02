// Funnel numbers per person for a period. Server-only. Used by the closer's counter
// strip and the end-of-day report; written so manager tools and dashboards can reuse it.
import { query } from './db.ts';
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

/**
 * One row per user id for the period [start, end). Pass instants; for a calendar day in
 * the team's zone use dayBounds(now, zone) or dayRange(key, zone) below.
 */
export async function funnelMetrics(userIds: readonly number[], start: Date, end: Date): Promise<Map<number, FunnelMetrics>> {
  const out = new Map<number, FunnelMetrics>();
  if (userIds.length === 0) return out;
  const { rows } = await query<FunnelMetrics>(
    `select u.id as user_id,
       (select count(*)::int from contact_attempts c where c.user_id = u.id and c.channel = 'call' and c.at >= $2 and c.at < $3) as dials,
       (select count(*)::int from contact_attempts c where c.user_id = u.id and c.channel = 'call' and c.outcome in ('connected', 'conversation') and c.at >= $2 and c.at < $3) as connects,
       (select count(*)::int from contact_attempts c where c.user_id = u.id and c.channel = 'call' and c.outcome = 'conversation' and c.at >= $2 and c.at < $3) as conversations,
       (select count(*)::int from appointments a where a.kind = 'first' and a.booked_at >= $2 and a.booked_at < $3
           and ((a.booked_by = 'setter' and a.setter_id = u.id) or (a.booked_by = 'closer' and a.closer_id = u.id))) as sets_made,
       (select count(*)::int from appointments a where a.closer_id = u.id and a.status <> 'cancelled' and a.scheduled_at >= $2 and a.scheduled_at < $3) as calls_scheduled,
       (select count(*)::int from appointments a where a.closer_id = u.id and a.status = 'held' and a.held_at >= $2 and a.held_at < $3) as calls_held,
       (select count(*)::int from appointments a where (a.closer_id = u.id or a.setter_id = u.id) and a.status = 'held' and a.held_at >= $2 and a.held_at < $3) as shows,
       (select count(*)::int from appointments a where (a.closer_id = u.id or a.setter_id = u.id) and a.status = 'no_show' and a.scheduled_at >= $2 and a.scheduled_at < $3) as no_shows,
       (select count(*)::int from appointments a where a.closer_id = u.id and a.status = 'held' and a.offer_made and a.held_at >= $2 and a.held_at < $3) as offers_made,
       (select count(*)::int from sales s where (s.closer_id = u.id or s.setter_id = u.id) and s.closed_at >= $2 and s.closed_at < $3) as closes,
       (select coalesce(sum(s.amount), 0)::float8 from sales s where (s.closer_id = u.id or s.setter_id = u.id) and s.closed_at >= $2 and s.closed_at < $3) as revenue,
       (select count(*)::int from sales s where s.closer_id = u.id and s.self_generated and s.closed_at >= $2 and s.closed_at < $3) as self_generated_closes,
       (select count(*)::int from referral_asks r where r.closer_id = u.id and r.asked_at >= $2 and r.asked_at < $3) as referrals_asked,
       (select coalesce(sum(r.names_received), 0)::int from referral_asks r where r.closer_id = u.id and r.asked_at >= $2 and r.asked_at < $3) as referrals_received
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
