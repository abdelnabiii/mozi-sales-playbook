// Database access for bootcamp cohorts, coaching plans and promotion reviews. Server-only.
import { forbidden, notFound } from 'next/navigation';
import type { SessionUser } from './auth.ts';
import { getChapterSource } from './content.ts';
import { sourceDailyReadings } from './content-tables.ts';
import { query, queryOne } from './db.ts';
import { isExec, isLeader } from './roles.ts';
import { getAllSettings, parseOptionalCount } from './settings.ts';

export const chapter09 = (): string => getChapterSource('09')?.markdown ?? '';

export type Cohort = {
  id: number;
  name: string;
  start_date: string;
  track: 'setter' | 'closer';
  manager_id: number | null;
  manager_name: string | null;
  survey_buckets: { bucket: string; point: string; action: string }[];
  created_at: Date;
};

const COHORT_SELECT = `select c.id, c.name, c.start_date::text as start_date, c.track, c.manager_id, m.name as manager_name, c.survey_buckets, c.created_at
                         from cohorts c left join users m on m.id = c.manager_id`;

/** A manager runs the cohorts they manage; top management sees every cohort. */
export const canRunCohort = (user: SessionUser, cohort: Pick<Cohort, 'manager_id'>): boolean => isExec(user) || (isLeader(user) && cohort.manager_id === user.id);

export async function listCohorts(user: SessionUser): Promise<(Cohort & { members: number })[]> {
  const { rows } = await query<Cohort & { members: number }>(
    `${COHORT_SELECT.replace('c.created_at', `c.created_at, (select count(*)::int from cohort_members x where x.cohort_id = c.id) as members`)}
      where $1::boolean or c.manager_id = $2 order by c.start_date desc, c.id desc`,
    [isExec(user), user.id],
  );
  return rows;
}

export async function getCohort(id: number): Promise<Cohort | null> {
  return queryOne<Cohort>(`${COHORT_SELECT} where c.id = $1`, [id]);
}

/** For pages: the cohort; 404 when there is none, 403 when this person does not run it. */
export async function requireCohort(user: SessionUser, idText: string): Promise<Cohort> {
  if (!isLeader(user)) forbidden();
  if (!/^\d{1,15}$/.test(idText)) notFound();
  const cohort = await getCohort(Number(idText));
  if (!cohort) notFound();
  if (!canRunCohort(user, cohort)) forbidden();
  return cohort;
}

/** For actions: the cohort when this person runs it, otherwise null. */
export async function getRunCohort(user: SessionUser, id: number): Promise<Cohort | null> {
  const cohort = await getCohort(id);
  return cohort && canRunCohort(user, cohort) ? cohort : null;
}

export type Member = { id: number; cohort_id: number; user_id: number; name: string; status: string; has_survey_link: boolean; survey_submitted_at: Date | null };

export async function listMembers(cohortId: number): Promise<Member[]> {
  const { rows } = await query<Member>(
    `select cm.id, cm.cohort_id, cm.user_id, u.name, cm.status, cm.survey_token_hash is not null as has_survey_link, s.submitted_at as survey_submitted_at
       from cohort_members cm join users u on u.id = cm.user_id left join cohort_surveys s on s.member_id = cm.id
      where cm.cohort_id = $1 order by lower(u.name)`,
    [cohortId],
  );
  return rows;
}

export type Membership = { member_id: number; status: string; cohort_id: number; cohort_name: string; start_date: string; track: 'setter' | 'closer'; manager_name: string | null };

/** The person's own place in a cohort that is still running: the newest active membership, or null. */
export async function activeMembership(userId: number): Promise<Membership | null> {
  return queryOne<Membership>(
    `select cm.id as member_id, cm.status, c.id as cohort_id, c.name as cohort_name, c.start_date::text as start_date, c.track, m.name as manager_name
       from cohort_members cm join cohorts c on c.id = cm.cohort_id left join users m on m.id = c.manager_id
      where cm.user_id = $1 and cm.status in ('active', 'extended')
      order by c.start_date desc, cm.id desc limit 1`,
    [userId],
  );
}

export type DayRecord = {
  member_id: number;
  day_number: number;
  attended: boolean | null;
  script_readings: number;
  one_to_one_start: boolean;
  one_to_one_middle: boolean;
  one_to_one_end: boolean;
  exit_check_passed: boolean | null;
  notes: string | null;
};

export async function dayRecords(memberIds: readonly number[]): Promise<DayRecord[]> {
  if (memberIds.length === 0) return [];
  const { rows } = await query<DayRecord>(
    `select member_id, day_number, attended, script_readings, one_to_one_start, one_to_one_middle, one_to_one_end, exit_check_passed, notes
       from bootcamp_days where member_id = any($1) order by member_id, day_number`,
    [memberIds],
  );
  return rows;
}

export type TestRecord = { id: number; member_id: number; attempt: number; results: { lines?: Record<string, string>; objections?: string[] }; passed: boolean; assessor_name: string | null; test_date: string; practise_item: string | null; retest_date: string | null };

export async function testRecords(memberIds: readonly number[]): Promise<TestRecord[]> {
  if (memberIds.length === 0) return [];
  const { rows } = await query<TestRecord>(
    `select t.id, t.member_id, t.attempt, t.results, t.passed, u.name as assessor_name, t.test_date::text as test_date, t.practise_item, t.retest_date::text as retest_date
       from graduation_tests t left join users u on u.id = t.assessor_id where t.member_id = any($1) order by t.member_id, t.attempt`,
    [memberIds],
  );
  return rows;
}

/** The daily minimum of script readings. The default is the source team's figure; null when the setting is cleared. */
export async function dailyReadingsMinimum(): Promise<number | null> {
  return parseOptionalCount((await getAllSettings())['bootcamp.daily_script_readings']);
}

/** True when the minimum in use is the source team's own figure, so the screen can label it. */
export const isSourceReadingsFigure = (minimum: number | null): boolean => minimum !== null && minimum === sourceDailyReadings(chapter09());

export const PROMOTION_SETTING_KEYS = ['promotion.dial_hours_per_day', 'promotion.closed_sets_per_month', 'promotion.show_rate', 'promotion.close_rate_on_sets'] as const;

/** The team's own promotion thresholds, in the order of the playbook's list. Null where none is set. */
export async function promotionThresholds(): Promise<(number | null)[]> {
  const raw = await getAllSettings();
  return PROMOTION_SETTING_KEYS.map((key) => {
    const text = (raw[key] ?? '').trim();
    return /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
  });
}
