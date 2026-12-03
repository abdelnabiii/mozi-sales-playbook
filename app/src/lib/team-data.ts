// Database access shared by the manager tools: the reps a person manages, targets, ramp gates,
// stalled deals and the call review queue. Server-only.
import { forbidden, notFound } from 'next/navigation';
import type { SessionUser } from './auth.ts';
import { getChapterSource } from './content.ts';
import { query, queryOne } from './db.ts';
import type { FunnelCounts, MetricKey } from './funnel.ts';
import { METRICS, targetValue } from './funnel.ts';
import type { Bucket } from './periods.ts';
import { lastWeeks } from './periods.ts';
import type { GateKey, GateResult, RampThresholds, RampTrack, RampWeek } from './ramp.ts';
import { currentGate, evaluateCloserRamp, evaluateSetterRamp, isBehind, parseRampThresholds } from './ramp.ts';
import { hasRole, isExec } from './roles.ts';
import { getAllSettings, parseOptionalCount } from './settings.ts';
import { bucketedCounts } from './team-metrics.ts';
import { canManageRep, canViewRep } from './team-rules.ts';

/** A chapter's Markdown, or '' when the file is missing. */
export const chapterMarkdown = (num: string): string => getChapterSource(num)?.markdown ?? '';

// ---------- reps ----------

export type Rep = { id: number; name: string; roles: string[]; manager_id: number | null; created_at: Date };

/** The active setters and closers this person manages: a manager's own reports; everyone for top management. */
export async function listReps(user: SessionUser): Promise<Rep[]> {
  const { rows } = await query<Rep>(
    `select id, name, roles, manager_id, created_at from users
      where active and roles && array['setter', 'closer']::text[] and ($1::boolean or manager_id = $2)
      order by lower(name)`,
    [isExec(user), user.id],
  );
  return rows;
}

export async function getRep(id: number): Promise<Rep | null> {
  return queryOne<Rep>(
    `select id, name, roles, manager_id, created_at from users where id = $1 and active and roles && array['setter', 'closer']::text[]`,
    [id],
  );
}

/** For pages: the rep, 404 when there is none, 403 when this person may not see them. `canManage` is false for the rep themselves. */
export async function requireRep(user: SessionUser, idText: string): Promise<{ rep: Rep; canManage: boolean }> {
  if (!/^\d{1,15}$/.test(idText)) notFound();
  const rep = await getRep(Number(idText));
  if (!rep) {
    if (!hasRole(user, 'manager', 'exec')) forbidden();
    notFound();
  }
  if (!canViewRep(user, rep)) forbidden();
  return { rep, canManage: canManageRep(user, rep) };
}

/** For actions: the rep when this person manages them, otherwise null. */
export async function getManagedRep(user: SessionUser, id: number): Promise<Rep | null> {
  const rep = await getRep(id);
  return rep && canManageRep(user, rep) ? rep : null;
}

export const tracksOf = (rep: { roles: readonly string[] }): RampTrack[] =>
  (['setter', 'closer'] as const).filter((track) => rep.roles.includes(track));

// ---------- targets ----------

export type TargetScope = 'team' | 'setter' | 'closer';
export type TargetPeriod = 'any' | 'day' | 'week' | 'month';
export type Targets = Map<string, number>;
export const targetKey = (metric: string, scope: TargetScope, period: TargetPeriod) => `${metric}:${scope}:${period}`;

/** Every target that has a value, keyed by targetKey(). */
export async function getTargets(): Promise<Targets> {
  const { rows } = await query<{ metric: string; scope: TargetScope; period: TargetPeriod; value: string }>(
    `select metric, scope, period, value from targets where value is not null`,
  );
  return new Map(rows.map((row) => [targetKey(row.metric, row.scope, row.period), Number(row.value)]));
}

/**
 * The target for a metric in the metric's own unit, or null. Rates and ratios have one team
 * target whatever the period; a count has a target per period, for the team or for one rep's role.
 */
export function targetFor(targets: Targets, metric: MetricKey, scope: TargetScope, period: 'day' | 'week' | 'month'): number | null {
  const stored = METRICS[metric].kind === 'count' ? targets.get(targetKey(metric, scope, period)) : targets.get(targetKey(metric, 'team', 'any'));
  return targetValue(metric, stored);
}

/** The targets a rep's figures are judged against, for diagnosis and table cells. */
export function repTargets(targets: Targets, keys: readonly MetricKey[], track: RampTrack, period: 'day' | 'week' | 'month'): Partial<Record<MetricKey, number | null>> {
  return Object.fromEntries(keys.map((key) => [key, targetFor(targets, key, track, period)]));
}

// ---------- ramp gates ----------

export async function getRampThresholds(): Promise<RampThresholds> {
  return parseRampThresholds(await getAllSettings());
}

export type ClearedGate = { gate: string; cleared_at: Date | null; cleared_by_name: string | null; note: string | null };
export type RepRamp = {
  track: RampTrack;
  results: GateResult[];
  cleared: ClearedGate[];
  /** The first gate not yet cleared; null when the rep is through every gate of the track. */
  current: GateKey | null;
  behind: boolean;
  /** Gates with an active ramp record (in progress, not cleared): the caps of these gates are enforced. */
  active: string[];
};

const rampWeek = (c: FunnelCounts): RampWeek => ({
  connects: c.connects, conversations: c.conversations, sets: c.sets, shows: c.shows, no_shows: c.no_shows,
  set_closes: c.set_closes, held: c.held, offers: c.offers, closes: c.closes, self_closes: c.self_closes,
});

/** The completed weeks the gates are judged on: the four before the current week, oldest first. */
export const rampWeeks = (now: Date, zone: string): Bucket[] => lastWeeks(now, zone, 5).slice(0, 4);

/** Each rep's gates for each track they hold, judged on the last completed weeks. Two queries for any number of reps. */
export async function loadRamp(reps: readonly Rep[], zone: string, now: Date = new Date()): Promise<Map<number, RepRamp[]>> {
  const out = new Map<number, RepRamp[]>();
  if (reps.length === 0) return out;
  const ids = reps.map((rep) => rep.id);
  const weeks = rampWeeks(now, zone);
  const [cube, thresholds, cleared] = await Promise.all([
    bucketedCounts(ids, weeks),
    getRampThresholds(),
    query<ClearedGate & { user_id: number; track: RampTrack; status: string }>(
      `select r.user_id, r.track, r.gate, r.status, r.cleared_at, r.note, u.name as cleared_by_name
         from ramp_status r left join users u on u.id = r.cleared_by
        where r.user_id = any($1)`,
      [ids],
    ),
  ]);
  for (const rep of reps) {
    // Weeks before the rep joined are not evidence either way.
    const figures = weeks.map((week, i) => ({ week, counts: cube.get(rep.id, i) })).filter(({ week }) => week.end > rep.created_at).map(({ counts }) => rampWeek(counts));
    out.set(
      rep.id,
      tracksOf(rep).map((track) => {
        const results = track === 'setter' ? evaluateSetterRamp(figures, thresholds) : evaluateCloserRamp(figures, thresholds);
        const rows = cleared.rows.filter((row) => row.user_id === rep.id && row.track === track);
        const mine = rows.filter((row) => row.status === 'cleared');
        const gates = mine.map((row) => row.gate);
        const active = rows.filter((row) => row.status === 'in_progress').map((row) => row.gate);
        return { track, results, cleared: mine, current: currentGate(track, gates), behind: isBehind(results, gates), active };
      }),
    );
  }
  return out;
}

// ---------- pipeline inspection ----------

/** The app's own default when the setting is empty. The source gives no figure for it. */
export const STALLED_DAYS_APP_DEFAULT = 7;

export async function getStalledDays(): Promise<{ days: number; isAppDefault: boolean }> {
  const set = parseOptionalCount((await getAllSettings()).pipeline_stalled_days);
  return set === null || set === 0 ? { days: STALLED_DAYS_APP_DEFAULT, isAppDefault: true } : { days: set, isAppDefault: false };
}

/**
 * How long after its time a call with nothing recorded counts as missed. The app's own figure, not
 * the source's: it keeps a call that is running, or has only just ended, off the list.
 */
export const MISSED_GRACE_MINUTES_APP_DEFAULT = 30;

export const STALL_CATEGORIES = ['forgotten', 'missed_follow_up', 'no_referral_ask', 'no_show', 'handover'] as const;
export type StallCategory = (typeof STALL_CATEGORIES)[number];

export type StalledDeal = {
  category: StallCategory;
  lead_id: number;
  appointment_id: number | null;
  at: Date | null;
  detail: string | null;
  name: string;
  company: string | null;
  status: string;
  setter_id: number | null;
  closer_id: number | null;
  setter_name: string | null;
  closer_name: string | null;
  last_contact_at: Date | null;
  review_id: number | null;
  review_next_step: string | null;
  review_owner_name: string | null;
  review_due: string | null;
  review_at: Date | null;
};

/**
 * Stalled deals for the reps given (null for everyone), by the five things chapter 10's pipeline
 * inspection looks for. Each row carries the latest review saved for the lead. One query.
 * A missed follow-up is a call, first or follow-up, still marked scheduled more than `graceMinutes`
 * after its time: nothing was recorded for it. Opted-out and test leads are never listed.
 */
export async function stalledDeals(repIds: readonly number[] | null, stalledDays: number, now: Date = new Date(), graceMinutes: number = MISSED_GRACE_MINUTES_APP_DEFAULT): Promise<StalledDeal[]> {
  const cutoff = new Date(now.getTime() - stalledDays * 24 * 60 * 60 * 1000);
  const { rows } = await query<StalledDeal>(
    `with scope as (
       select l.id, l.status, l.created_at,
              (select max(x) from (
                 select max(c.at) as x from contact_attempts c where c.lead_id = l.id
                 union all select max(m.sent_at) from message_log m where m.lead_id = l.id
                 union all select max(a.held_at) from appointments a where a.lead_id = l.id) t) as last_contact_at
         from leads l
        where not l.do_not_contact and not l.is_test and ($1::boolean or l.setter_id = any($2) or l.closer_id = any($2))
     ),
     found as (
       select 'forgotten' as category, s.id as lead_id, null::bigint as appointment_id, coalesce(s.last_contact_at, s.created_at) as at, null::text as detail
         from scope s
        where s.status in ('working', 'pipeline') and coalesce(s.last_contact_at, s.created_at) < $3
       union all
       select 'missed_follow_up', a.lead_id, a.id, a.scheduled_at, a.kind
         from appointments a join scope s on s.id = a.lead_id
        where a.status = 'scheduled' and a.scheduled_at < $5
       union all
       select 'no_referral_ask', s.id, null, (select max(x.closed_at) from sales x where x.lead_id = s.id), null
         from scope s
        where s.status = 'won' and not exists (select 1 from referral_asks r where r.customer_lead_id = s.id)
       union all
       select 'no_show', a.lead_id, a.id, a.scheduled_at, null
         from appointments a join scope s on s.id = a.lead_id
        where a.status = 'no_show'
          and not exists (select 1 from appointments n where n.lead_id = a.lead_id and n.scheduled_at > a.scheduled_at)
          and not exists (select 1 from contact_attempts c where c.lead_id = a.lead_id and c.at > a.scheduled_at)
          and not exists (select 1 from message_log m where m.lead_id = a.lead_id and m.sent_at > a.scheduled_at)
       union all
       select 'handover', a.lead_id, a.id, a.booked_at,
              case when n.has_note and not r.has_reply then 'no_reply' when r.has_reply then 'no_note' else 'both' end
         from appointments a join scope s on s.id = a.lead_id
         cross join lateral (select exists (select 1 from call_notes x where x.lead_id = a.lead_id) as has_note) n
         cross join lateral (select exists (select 1 from message_log x where x.lead_id = a.lead_id and x.template_key = 'closer_reply') as has_reply) r
        where a.status = 'scheduled' and a.kind = 'first' and a.booked_by = 'setter' and a.scheduled_at >= $4
          and (not n.has_note or not r.has_reply)
     )
     select f.category, f.lead_id, f.appointment_id, f.at, f.detail, l.name, l.company, l.status, l.setter_id, l.closer_id,
            su.name as setter_name, cu.name as closer_name, s.last_contact_at,
            pr.id as review_id, pr.next_step as review_next_step, pr.due_date::text as review_due, pr.created_at as review_at, ou.name as review_owner_name
       from found f
       join scope s on s.id = f.lead_id
       join leads l on l.id = f.lead_id
       left join users su on su.id = l.setter_id
       left join users cu on cu.id = l.closer_id
       left join lateral (select p.* from pipeline_reviews p where p.lead_id = f.lead_id order by p.created_at desc limit 1) pr on true
       left join users ou on ou.id = pr.owner_id
      order by f.category, f.at nulls last
      limit 400`,
    [repIds === null, repIds ?? [], cutoff, now, new Date(now.getTime() - graceMinutes * 60_000)],
  );
  return rows;
}

/** A deal counts as still stalled until a review has been saved for it since it was found. */
export const needsReview = (deal: StalledDeal): boolean => deal.review_at === null || (deal.at !== null && deal.review_at < deal.at);

// ---------- call review ----------

export type ReviewItem = {
  kind: 'report' | 'appointment';
  rep_id: number;
  rep_name: string;
  url: string;
  appointment_id: number | null;
  lead_name: string | null;
  day: string;
};

/** Calls waiting for review: hardest-call links from end-of-day reports, and appointments with a recording, not yet scored. */
export async function reviewQueue(repIds: readonly number[] | null): Promise<ReviewItem[]> {
  const { rows } = await query<ReviewItem>(
    `select 'report' as kind, r.user_id as rep_id, u.name as rep_name, r.hardest_call_url as url, null::bigint as appointment_id,
            null::text as lead_name, r.day::text as day
       from eod_reports r join users u on u.id = r.user_id
      where r.hardest_call_url is not null and ($1::boolean or r.user_id = any($2))
        and not exists (select 1 from scorecards s where s.rep_id = r.user_id and s.recording_url = r.hardest_call_url)
     union all
     select 'appointment', a.closer_id, u.name, a.recording_url, a.id, l.name, coalesce(a.held_at, a.scheduled_at)::date::text
       from appointments a join users u on u.id = a.closer_id join leads l on l.id = a.lead_id
      where a.recording_url is not null and not l.is_test and ($1::boolean or a.closer_id = any($2))
        and not exists (select 1 from scorecards s where s.appointment_id = a.id)
      order by day desc
      limit 200`,
    [repIds === null, repIds ?? []],
  );
  return rows;
}

/** The ids to scope a team query by: null (everyone) for top management, otherwise the manager's reps. */
export const scopeIds = (user: SessionUser, reps: readonly Rep[]): number[] | null => (isExec(user) ? null : reps.map((rep) => rep.id));
