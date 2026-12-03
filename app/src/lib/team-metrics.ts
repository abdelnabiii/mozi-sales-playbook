// Funnel counts for many people and many periods in one grouped query. Server-only.
// The dashboards, the rep page, the ramp gates and the leaderboard all read from here.
import { query } from './db.ts';
import type { FunnelCounts, Segment } from './funnel.ts';
import { COUNT_KEYS, segmentOf, zeroCounts } from './funnel.ts';
import type { Range } from './periods.ts';
import { notTest } from './test-leads.ts';

/** user id 0 holds the team's counts with each appointment and sale counted once. */
export const TEAM = 0;

export type CountsCube = {
  /** Counts for one person (or TEAM), one bucket (by index) and one segment. Always an object, zeros when nothing happened. */
  get: (userId: number, bucket: number, segment?: Segment) => FunnelCounts;
};

type Row = { uid: number; i: number; source: string; k: keyof FunnelCounts; n: number };

// Every event reads its lead, and a test lead's events are left out here, once, for every dashboard,
// rep page, ramp gate, diagnosis and promotion review that reads the cube.
const REAL = notTest('l');

// One row per event: who it counts for, when, the lead's source, the count it adds to, the record it came from.
// A held call or a sale counts once for each of its setter and closer (once only when they are one person).
const EVENTS = `
  select c.user_id as uid, c.at, l.source, 'dials' as k, c.id as eid, 1::float8 as n
    from contact_attempts c join leads l on l.id = c.lead_id
   where ${REAL} and c.channel = 'call' and c.user_id = any($1) and c.at >= $4 and c.at < $5
  union all
  select c.user_id, c.at, l.source, 'connects', c.id, 1
    from contact_attempts c join leads l on l.id = c.lead_id
   where ${REAL} and c.channel = 'call' and c.outcome in ('connected', 'conversation') and c.user_id = any($1) and c.at >= $4 and c.at < $5
  union all
  select c.user_id, c.at, l.source, 'conversations', c.id, 1
    from contact_attempts c join leads l on l.id = c.lead_id
   where ${REAL} and c.channel = 'call' and c.outcome = 'conversation' and c.user_id = any($1) and c.at >= $4 and c.at < $5
  union all
  select case when a.booked_by = 'closer' then a.closer_id else a.setter_id end, a.booked_at, l.source, 'sets', a.id, 1
    from appointments a join leads l on l.id = a.lead_id
   where ${REAL} and a.kind = 'first' and a.booked_by in ('setter', 'closer') and a.booked_at >= $4 and a.booked_at < $5
     and (case when a.booked_by = 'closer' then a.closer_id else a.setter_id end) = any($1)
  union all
  select a.closer_id, a.scheduled_at, l.source, 'scheduled', a.id, 1
    from appointments a join leads l on l.id = a.lead_id
   where ${REAL} and a.status <> 'cancelled' and a.closer_id = any($1) and a.scheduled_at >= $4 and a.scheduled_at < $5
  union all
  select a.closer_id, a.held_at, l.source, 'held', a.id, 1
    from appointments a join leads l on l.id = a.lead_id
   where ${REAL} and a.status = 'held' and a.closer_id = any($1) and a.held_at >= $4 and a.held_at < $5
  union all
  select a.closer_id, a.held_at, l.source, 'offers', a.id, 1
    from appointments a join leads l on l.id = a.lead_id
   where ${REAL} and a.status = 'held' and a.offer_made and a.closer_id = any($1) and a.held_at >= $4 and a.held_at < $5
  union all
  select p.uid, a.held_at, l.source, 'shows', a.id, 1
    from appointments a join leads l on l.id = a.lead_id
    cross join lateral (select distinct x as uid from unnest(array[a.closer_id, a.setter_id]) as x where x = any($1)) p
   where ${REAL} and a.status = 'held' and a.held_at >= $4 and a.held_at < $5
  union all
  select p.uid, a.scheduled_at, l.source, 'no_shows', a.id, 1
    from appointments a join leads l on l.id = a.lead_id
    cross join lateral (select distinct x as uid from unnest(array[a.closer_id, a.setter_id]) as x where x = any($1)) p
   where ${REAL} and a.status = 'no_show' and a.scheduled_at >= $4 and a.scheduled_at < $5
  union all
  select p.uid, s.closed_at, l.source, v.k, s.id, v.n
    from sales s join leads l on l.id = s.lead_id
    cross join lateral (select distinct x as uid from unnest(array[s.closer_id, s.setter_id]) as x where x = any($1)) p
    cross join lateral (values ('closes', 1::float8), ('revenue', coalesce(s.amount, 0)::float8)) as v (k, n)
   where ${REAL} and s.closed_at >= $4 and s.closed_at < $5
  union all
  select p.uid, s.closed_at, l.source, 'referral_closes', s.id, 1
    from sales s join leads l on l.id = s.lead_id
    cross join lateral (select distinct x as uid from unnest(array[s.closer_id, s.setter_id]) as x where x = any($1)) p
   where ${REAL} and l.source = 'referral' and s.closed_at >= $4 and s.closed_at < $5
  union all
  select s.closer_id, s.closed_at, l.source, 'self_closes', s.id, 1
    from sales s join leads l on l.id = s.lead_id
   where ${REAL} and s.self_generated and s.closer_id = any($1) and s.closed_at >= $4 and s.closed_at < $5
  union all
  select s.setter_id, s.closed_at, l.source, 'set_closes', s.id, 1
    from sales s join leads l on l.id = s.lead_id
   where ${REAL} and not s.self_generated and s.setter_id = any($1) and s.closed_at >= $4 and s.closed_at < $5
  union all
  select r.closer_id, r.asked_at, l.source, v.k, r.id, v.n
    from referral_asks r join leads l on l.id = r.customer_lead_id
    cross join lateral (values ('referrals_asked', 1::float8), ('referrals_received', r.names_received::float8)) as v (k, n)
   where ${REAL} and r.closer_id = any($1) and r.asked_at >= $4 and r.asked_at < $5`;

/**
 * Counts for each person in each bucket, split by lead source. Buckets may be days, weeks or
 * months; they should not overlap. One query, whatever the number of people and buckets.
 */
export async function bucketedCounts(userIds: readonly number[], buckets: readonly Range[]): Promise<CountsCube> {
  const cells = new Map<string, FunnelCounts>();
  const cell = (uid: number, i: number, segment: Segment) => {
    const key = `${uid}:${i}:${segment}`;
    let counts = cells.get(key);
    if (!counts) {
      counts = zeroCounts();
      cells.set(key, counts);
    }
    return counts;
  };
  if (userIds.length > 0 && buckets.length > 0) {
    const starts = buckets.map((b) => b.start);
    const ends = buckets.map((b) => b.end);
    const min = new Date(Math.min(...starts.map((d) => d.getTime())));
    const max = new Date(Math.max(...ends.map((d) => d.getTime())));
    const { rows } = await query<Row>(
      `with b as (select s, e, (i - 1)::int as i from unnest($2::timestamptz[], $3::timestamptz[]) with ordinality as t (s, e, i)),
            ev as (${EVENTS}),
            evb as (select ev.uid, ev.source, ev.k, ev.eid, ev.n, b.i from ev join b on ev.at >= b.s and ev.at < b.e)
       select uid, i, source, k, sum(n)::float8 as n from evb group by uid, i, source, k
       union all
       select 0::bigint, i, source, k, sum(n)::float8
         from (select distinct on (k, eid, i) i, source, k, n from evb) d group by i, source, k`,
      [userIds, starts, ends, min, max],
    );
    for (const row of rows) {
      if (!(COUNT_KEYS as readonly string[]).includes(row.k)) continue;
      cell(row.uid, row.i, 'all')[row.k] += row.n;
      cell(row.uid, row.i, segmentOf(row.source))[row.k] += row.n;
    }
  }
  return { get: (userId, bucket, segment = 'all') => cells.get(`${userId}:${bucket}:${segment}`) ?? zeroCounts() };
}

export type SpeedToLead = { tier: string | null; leads: number; medianMinutes: number | null };

/**
 * Speed to lead: the median time from opt-in to the first call, for leads that opted in during
 * the period and have been called. One row per lead tier, and one with tier null for all tiers.
 */
export async function speedToLead(userIds: readonly number[] | null, range: Range): Promise<{ overall: SpeedToLead; tiers: SpeedToLead[] }> {
  const { rows } = await query<{ tier: string | null; overall: boolean; leads: number; median_seconds: number | null }>(
    `select l.tier, grouping(l.tier) = 1 as overall, count(*)::int as leads,
            percentile_cont(0.5) within group (order by extract(epoch from f.first_at - l.opted_in_at))::float8 as median_seconds
       from leads l
       join lateral (select min(c.at) as first_at from contact_attempts c where c.lead_id = l.id and c.channel = 'call') f
         on f.first_at >= l.opted_in_at
      where ${REAL} and l.opted_in_at >= $1 and l.opted_in_at < $2 and ($3::boolean or l.setter_id = any($4))
      group by grouping sets ((l.tier), ())`,
    [range.start, range.end, userIds === null, userIds ?? []],
  );
  const shape = (row: (typeof rows)[number]): SpeedToLead => ({
    tier: row.tier,
    leads: row.leads,
    medianMinutes: row.median_seconds === null ? null : row.median_seconds / 60,
  });
  const overall = rows.find((row) => row.overall);
  return {
    overall: overall ? shape(overall) : { tier: null, leads: 0, medianMinutes: null },
    tiers: rows.filter((row) => !row.overall).map(shape).sort((a, b) => (a.tier ?? '9').localeCompare(b.tier ?? '9')),
  };
}

/** "12 min", "3.5 h" or "2.1 days". */
export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return '–';
  if (minutes < 90) return `${Math.round(minutes)} min`;
  if (minutes < 48 * 60) return `${Math.round((minutes / 60) * 10) / 10} h`;
  return `${Math.round((minutes / 1440) * 10) / 10} days`;
}

export type BookingWindow = { appointments: number; averageDays: number | null };

/**
 * The booking window: the average time, in days, between booking and the scheduled time, for
 * first appointments booked in the period. `userIds` null is everyone; otherwise appointments
 * whose setter or closer is one of them. One figure for all sources and one each for inbound and outbound.
 */
export async function bookingWindow(userIds: readonly number[] | null, range: Range): Promise<Record<Segment, BookingWindow>> {
  const { rows } = await query<{ source: string; n: number; total_days: number }>(
    `select l.source, count(*)::int as n, sum(extract(epoch from a.scheduled_at - a.booked_at) / 86400.0)::float8 as total_days
       from appointments a join leads l on l.id = a.lead_id
      where ${REAL} and a.kind = 'first' and a.booked_at >= $1 and a.booked_at < $2
        and ($3::boolean or a.setter_id = any($4) or a.closer_id = any($4))
      group by l.source`,
    [range.start, range.end, userIds === null, userIds ?? []],
  );
  const sums: Record<Segment, { n: number; days: number }> = { all: { n: 0, days: 0 }, inbound: { n: 0, days: 0 }, outbound: { n: 0, days: 0 } };
  for (const row of rows) {
    for (const segment of ['all', segmentOf(row.source)] as const) {
      sums[segment].n += row.n;
      sums[segment].days += row.total_days;
    }
  }
  const shape = (sum: { n: number; days: number }): BookingWindow => ({ appointments: sum.n, averageDays: sum.n > 0 ? sum.days / sum.n : null });
  return { all: shape(sums.all), inbound: shape(sums.inbound), outbound: shape(sums.outbound) };
}

/** "1.4 days", "1 day", or a dash. */
export function formatDays(days: number | null): string {
  if (days === null) return '–';
  const rounded = Math.round(days * 10) / 10;
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

/**
 * The dial minutes a person typed on their end-of-day reports, one list per range. A range is
 * given in day keys: its first day and the day after its last. Days with no figure are left out.
 */
export async function reportedDialMinutes(userId: number, ranges: readonly { fromDay: string; toDay: string }[]): Promise<number[][]> {
  if (ranges.length === 0) return [];
  const { rows } = await query<{ i: number; dial_minutes: number }>(
    `select (b.i - 1)::int as i, r.dial_minutes
       from unnest($2::date[], $3::date[]) with ordinality as b (f, t, i)
       join eod_reports r on r.user_id = $1 and r.day >= b.f and r.day < b.t and r.dial_minutes is not null`,
    [userId, ranges.map((range) => range.fromDay), ranges.map((range) => range.toDay)],
  );
  const out: number[][] = ranges.map(() => []);
  for (const row of rows) out[row.i].push(row.dial_minutes);
  return out;
}
