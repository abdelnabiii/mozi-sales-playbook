'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { hashToken, newToken, requireRole, requireUser } from '@/lib/auth';
import { graduationTest, surveyQuestions } from '@/lib/content-tables';
import { query, queryOne, withTransaction } from '@/lib/db';
import { emailOutcomeText, sendEmail, surveyEmail } from '@/lib/email';
import { SURVEY_LIMITS } from '@/lib/hiring';
import { callerHash, recentAttempts, recordAttempt } from '@/lib/public-limit';
import { getOrigin } from '@/lib/request';
import { isExec } from '@/lib/roles';
import { getTimezone, placeholders, setSettings } from '@/lib/settings';
import { listReps } from '@/lib/team-data';
import { dayKey } from '@/lib/time';
import { bootcampDay, graduationPassed, isSurveyBucket } from '@/lib/training';
import { activeMembership, chapter09, getRunCohort, listMembers } from '@/lib/training-data';

type LinkState = ActionState<{ link?: string; linkLabel?: string } | undefined>;

const Id = z.coerce.number().int().positive();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date.');
const OptionalDay = z.string().trim().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a date.').transform((v) => (v === '' ? null : v));
const field = (formData: FormData, name: string) => String(formData.get(name) ?? '');

// ---------- cohorts ----------

const CohortInput = z.object({
  name: z.string().trim().min(1, 'Give the cohort a name.').max(120),
  start_date: Day,
  track: z.enum(['setter', 'closer']),
  manager_id: z.string().trim().regex(/^\d{0,15}$/),
});

export async function createCohortAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = CohortInput.safeParse(Object.fromEntries(['name', 'start_date', 'track', 'manager_id'].map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  // A manager's cohort is their own; top management may name another manager.
  let managerId = user.id;
  if (isExec(user) && parsed.data.manager_id !== '') {
    const manager = await queryOne<{ id: number }>(`select id from users where id = $1 and active and roles && array['manager', 'exec']::text[]`, [Number(parsed.data.manager_id)]);
    if (!manager) return fail('Check the highlighted fields.', { manager_id: 'Choose an active manager.' });
    managerId = manager.id;
  }
  const created = await queryOne<{ id: number }>(`insert into cohorts (name, start_date, track, manager_id) values ($1, $2, $3, $4) returning id`, [parsed.data.name, parsed.data.start_date, parsed.data.track, managerId]);
  revalidatePath('/training');
  redirect(`/training/${(created as { id: number }).id}`);
}

export async function addMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ cohort_id: Id, user_id: Id }).safeParse({ cohort_id: field(formData, 'cohort_id'), user_id: field(formData, 'user_id') });
  if (!parsed.success) return fail('Choose a person to add.', { user_id: 'Choose a person to add.' });
  const cohort = await getRunCohort(user, parsed.data.cohort_id);
  if (!cohort) return fail('You do not run this cohort.');
  // Only someone this person manages can be added.
  const rep = (await listReps(user)).find((r) => r.id === parsed.data.user_id);
  if (!rep) return fail('Choose a person you manage.', { user_id: 'Choose a person you manage.' });
  await query(`insert into cohort_members (cohort_id, user_id) values ($1, $2) on conflict (cohort_id, user_id) do nothing`, [cohort.id, rep.id]);
  revalidatePath(`/training/${cohort.id}`);
  revalidatePath('/', 'layout');
  return { ok: true, message: `${rep.name} added to the cohort.` };
}

async function memberOf(user: Awaited<ReturnType<typeof requireRole>>, memberId: number) {
  const member = await queryOne<{ id: number; cohort_id: number; user_id: number; name: string; email: string }>(
    `select cm.id, cm.cohort_id, cm.user_id, u.name, u.email from cohort_members cm join users u on u.id = cm.user_id where cm.id = $1`,
    [memberId],
  );
  if (!member) return null;
  const cohort = await getRunCohort(user, member.cohort_id);
  return cohort ? { member, cohort } : null;
}

export async function setMemberStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ member_id: Id, status: z.enum(['active', 'graduated', 'extended', 'left']) }).safeParse({ member_id: field(formData, 'member_id'), status: field(formData, 'status') });
  if (!parsed.success) return invalid(parsed.error);
  const found = await memberOf(user, parsed.data.member_id);
  if (!found) return fail('You do not run this cohort.');
  await query(`update cohort_members set status = $2 where id = $1`, [found.member.id, parsed.data.status]);
  revalidatePath(`/training/${found.cohort.id}`);
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Status saved.' };
}

// ---------- the day grid ----------

/** Record one bootcamp day for every member of a cohort. */
export async function saveBootcampDayAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ cohort_id: Id, day: z.coerce.number().int().min(0).max(30) }).safeParse({ cohort_id: field(formData, 'cohort_id'), day: field(formData, 'day') });
  if (!parsed.success) return fail('That day was not found.');
  const cohort = await getRunCohort(user, parsed.data.cohort_id);
  if (!cohort) return fail('You do not run this cohort.');
  const members = await listMembers(cohort.id);
  const errors: Record<string, string> = {};
  const rows = members.map((member) => {
    const readings = field(formData, `readings_${member.id}`).trim();
    if (!/^\d{0,3}$/.test(readings)) errors[`readings_${member.id}`] = `${member.name}: script readings must be a whole number.`;
    const exit = field(formData, `exit_${member.id}`);
    return {
      id: member.id,
      attended: formData.get(`attended_${member.id}`) === 'on',
      readings: readings === '' ? 0 : Number(readings),
      start: formData.get(`o2o_start_${member.id}`) === 'on',
      middle: formData.get(`o2o_middle_${member.id}`) === 'on',
      end: formData.get(`o2o_end_${member.id}`) === 'on',
      exit: exit === 'pass' ? true : exit === 'not' ? false : null,
      notes: field(formData, `notes_${member.id}`).trim().slice(0, 1000) || null,
    };
  });
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  if (rows.length === 0) return fail('Add a member to the cohort first.');
  await withTransaction(async (client) => {
    for (const row of rows) {
      await client.query(
        `insert into bootcamp_days (member_id, day_number, attended, script_readings, one_to_one_start, one_to_one_middle, one_to_one_end, exit_check_passed, notes, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (member_id, day_number) do update
           set attended = excluded.attended, script_readings = excluded.script_readings, one_to_one_start = excluded.one_to_one_start,
               one_to_one_middle = excluded.one_to_one_middle, one_to_one_end = excluded.one_to_one_end, exit_check_passed = excluded.exit_check_passed,
               notes = excluded.notes, updated_by = excluded.updated_by, updated_at = now()`,
        [row.id, parsed.data.day, row.attended, row.readings, row.start, row.middle, row.end, row.exit, row.notes, user.id],
      );
    }
  });
  revalidatePath(`/training/${cohort.id}`);
  return { ok: true, message: `Day ${parsed.data.day} saved for ${rows.length} ${rows.length === 1 ? 'member' : 'members'}.` };
}

// ---------- the script graduation test ----------

/** Save one attempt at the script graduation test. Pass is worked out here: every line must be a pass. */
export async function saveGraduationTestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z
    .object({ member_id: Id, test_date: Day, practise_item: z.string().trim().max(500), retest_date: OptionalDay })
    .safeParse({ member_id: field(formData, 'member_id'), test_date: field(formData, 'test_date'), practise_item: field(formData, 'practise_item'), retest_date: field(formData, 'retest_date') });
  if (!parsed.success) return invalid(parsed.error);
  const found = await memberOf(user, parsed.data.member_id);
  if (!found) return fail('You do not run this cohort.');
  const test = graduationTest(chapter09());
  const lines = Object.fromEntries(test.lineKeys.map((key) => [key, field(formData, `line_${key}`)]));
  const missing = test.lineKeys.filter((key) => lines[key] !== 'pass' && lines[key] !== 'fail');
  if (missing.length > 0) return fail(`Mark every line pass or fail: ${missing.length} still to mark.`);
  const objections = test.criteria.flatMap((c) => (c.lines.length > 1 ? c.lines.map((line) => field(formData, `name_${line.key}`).trim().slice(0, 200)) : []));
  const passed = graduationPassed(test.lineKeys, lines);
  if (!passed && parsed.data.practise_item === '') return fail('After a fail, name the one item to practise before the retest.', { practise_item: 'Name the one item to practise.' });
  const attempt = await withTransaction(async (client) => {
    await client.query('select id from cohort_members where id = $1 for update', [found.member.id]);
    const next = await client.query<{ n: number }>(`select coalesce(max(attempt), 0) + 1 as n from graduation_tests where member_id = $1`, [found.member.id]);
    await client.query(
      `insert into graduation_tests (member_id, attempt, results, passed, assessor_id, test_date, practise_item, retest_date) values ($1, $2, $3::jsonb, $4, $5, $6, $7, $8)`,
      [found.member.id, next.rows[0].n, JSON.stringify({ lines, objections }), passed, user.id, parsed.data.test_date, parsed.data.practise_item || null, parsed.data.retest_date],
    );
    return next.rows[0].n;
  });
  revalidatePath(`/training/${found.cohort.id}`);
  revalidatePath(`/training/${found.cohort.id}/members/${found.member.id}`);
  return { ok: true, message: `Attempt ${attempt} saved: ${passed ? 'PASS' : 'FAIL'}.` };
}

// ---------- the day-8 survey ----------

/** Create the private link one member opens to answer the survey, and email it to them when asked and email is configured. Only the token's hash is stored; the link is shown once. */
export async function createSurveyLinkAction(_prev: LinkState, formData: FormData): Promise<LinkState> {
  const user = await requireRole('manager', 'exec');
  const id = Id.safeParse(field(formData, 'member_id'));
  if (!id.success) return fail('That member was not found.');
  const found = await memberOf(user, id.data);
  if (!found) return fail('You do not run this cohort.');
  if (await queryOne(`select 1 from cohort_surveys where member_id = $1`, [found.member.id])) return fail(`${found.member.name} has already answered the survey.`);
  const token = newToken();
  await query(`update cohort_members set survey_token_hash = $2 where id = $1`, [found.member.id, hashToken(token)]);
  revalidatePath(`/training/${found.cohort.id}/members/${found.member.id}`);
  const link = `${await getOrigin()}/training/survey/${token}`;
  // Emailed to the member only when the manager asks for it and email sending is configured.
  const note =
    formData.get('email_link') === 'on'
      ? emailOutcomeText(await sendEmail({ to: found.member.email, ...surveyEmail({ name: found.member.name, link, company: (await placeholders()).COMPANY }) }), found.member.email)
      : 'No email was sent: you did not ask for one. Send the link to them privately.';
  return {
    ok: true,
    message: `Survey link created for ${found.member.name}. ${note} The link is shown only once and replaces any earlier link.`,
    data: { link, linkLabel: `Private survey link for ${found.member.name}` },
  };
}

function readAnswers(formData: FormData): string[] | null {
  const answers = surveyQuestions(chapter09()).map((_, i) => field(formData, `answer_${i + 1}`).trim());
  if (answers.some((a) => a.length > 2000)) return null;
  return answers;
}

async function storeSurvey(memberId: number, answers: string[]): Promise<boolean> {
  const padded = [...answers, '', '', '', '', ''].slice(0, 5);
  const inserted = await query(
    `insert into cohort_surveys (member_id, answer_1, answer_2, answer_3, answer_4, answer_5) values ($1, $2, $3, $4, $5, $6) on conflict (member_id) do nothing`,
    [memberId, ...padded],
  );
  return (inserted.rowCount ?? 0) > 0;
}

/** A member answers the survey from their own bootcamp page. */
export async function submitOwnSurveyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const membership = await activeMembership(user.id);
  if (!membership) return fail('You are not in a running bootcamp cohort.');
  const answers = readAnswers(formData);
  if (!answers) return fail('Keep each answer under 2,000 characters.');
  if (answers.every((a) => a === '')) return fail('Answer at least one question.');
  if (!(await storeSurvey(membership.member_id, answers))) return fail('You have already answered this survey.');
  revalidatePath('/bootcamp');
  return { ok: true, message: 'Thank you. Your answers went to your manager only.' };
}

const TOKEN_GONE = 'This survey link is not valid, or the survey has already been answered.';

/**
 * A member answers through the private link. No session: the token is the credential. Attempts are
 * limited per network address, and the reply never says whose link it is.
 */
export async function submitSurveyByTokenAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = field(formData, 'token');
  const ipHash = await callerHash();
  const counts = await recentAttempts('survey', ipHash, SURVEY_LIMITS.perIpMinutes);
  if (counts.fromIp >= SURVEY_LIMITS.perIp) return fail('Too many attempts from this connection. Try again later.');
  await recordAttempt('survey', ipHash, null, false);
  if (token.length < 20 || token.length > 200) return fail(TOKEN_GONE);
  const answers = readAnswers(formData);
  if (!answers) return fail('Keep each answer under 2,000 characters.');
  if (answers.every((a) => a === '')) return fail('Answer at least one question.');
  const member = await queryOne<{ id: number }>(`select id from cohort_members where survey_token_hash = $1`, [hashToken(token)]);
  if (!member || !(await storeSurvey(member.id, answers))) return fail(TOKEN_GONE);
  // The link works once.
  await query(`update cohort_members set survey_token_hash = null where id = $1`, [member.id]);
  redirect('/training/survey/thanks');
}

/** The manager's sorting of the survey answers into the playbook's three groups, stored on the cohort. */
export async function saveSurveyBucketsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const id = Id.safeParse(field(formData, 'cohort_id'));
  if (!id.success) return fail('That cohort was not found.');
  const cohort = await getRunCohort(user, id.data);
  if (!cohort) return fail('You do not run this cohort.');
  const buckets: { bucket: string; point: string; action: string }[] = [];
  for (let i = 0; i < 40; i += 1) {
    const point = field(formData, `point_${i}`).trim().slice(0, 1000);
    const bucket = field(formData, `bucket_${i}`);
    if (point === '') continue;
    if (!isSurveyBucket(bucket)) return fail(`Choose a group for "${point.slice(0, 60)}".`);
    buckets.push({ bucket, point, action: field(formData, `action_${i}`).trim().slice(0, 1000) });
  }
  await query(`update cohorts set survey_buckets = $2::jsonb where id = $1`, [cohort.id, JSON.stringify(buckets)]);
  revalidatePath(`/training/${cohort.id}/survey`);
  return { ok: true, message: `Saved ${buckets.length} ${buckets.length === 1 ? 'point' : 'points'}.` };
}

// ---------- the member's own page ----------

/** A member adds one script reading to today's count. They can change nothing else on their record. */
export async function addReadingAction(): Promise<void> {
  const user = await requireUser();
  const membership = await activeMembership(user.id);
  if (!membership) return;
  const day = bootcampDay(membership.start_date, dayKey(new Date(), await getTimezone()));
  if (day === null) return;
  await query(
    `insert into bootcamp_days (member_id, day_number, script_readings) values ($1, $2, 1)
     on conflict (member_id, day_number) do update set script_readings = least(bootcamp_days.script_readings + 1, 500), updated_at = now()`,
    [membership.member_id, day],
  );
  revalidatePath('/bootcamp');
}

/** The daily minimum of script readings. Top management only. Empty means no minimum. */
export async function saveReadingsMinimumAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const value = field(formData, 'daily_script_readings').trim();
  if (!/^\d{0,3}$/.test(value)) return fail('Enter a whole number, or leave it empty.', { daily_script_readings: 'Enter a whole number, or leave it empty.' });
  await setSettings({ 'bootcamp.daily_script_readings': value });
  revalidatePath('/training');
  revalidatePath('/bootcamp');
  return { ok: true, message: 'Daily minimum saved.' };
}
