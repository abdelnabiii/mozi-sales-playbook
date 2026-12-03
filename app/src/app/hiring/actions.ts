'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { normaliseEmail, requireRole } from '@/lib/auth';
import { cultureQuestions, offerChecklist, skillsFailCriteria, skillsScorecard } from '@/lib/content-tables';
import { query, queryOne, withTransaction } from '@/lib/db';
import { emailOutcomeText, inviteEmail, sendEmail } from '@/lib/email';
import { canHire, canMarkReady, canMove, canReissueInvite, cleanSkillScores, isHttpUrl, isSource, nextStage, ROLES_APPLIED, skillsResult, STAGE_DATE_COLUMN } from '@/lib/hiring';
import type { Stage } from '@/lib/hiring';
import { chapter07, getApplicant, getHiringSettings, insertApplicant, PAGE_TEXT_FIELDS } from '@/lib/hiring-data';
import { createInvite } from '@/lib/invites';
import { getOrigin } from '@/lib/request';
import { placeholders, setSettings } from '@/lib/settings';

type LinkState = ActionState<{ link?: string; linkLabel?: string } | undefined>;

const Id = z.coerce.number().int().positive();
const field = (formData: FormData, name: string) => String(formData.get(name) ?? '');
const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).transform((v) => (v === '' ? null : v));
const link = (label: string, required = false) =>
  z.string().trim().max(2000).refine((v) => (v === '' ? !required : isHttpUrl(v)), required ? `${label}: give a link starting with http:// or https://.` : `${label}: a link must start with http:// or https://.`).transform((v) => (v === '' ? null : v));
const OptionalDay = z.string().trim().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a date.').transform((v) => (v === '' ? null : v));
const Years = z.string().trim().refine((v) => v === '' || (/^\d{1,2}(\.\d)?$/.test(v)), 'Years of experience: enter a number such as 2 or 1.5.').transform((v) => (v === '' ? null : Number(v)));
const Source = z.string().trim().refine((v) => v === '' || isSource(v), 'Choose a source from the list.').transform((v) => (v === '' ? null : v));
const Met = z.enum(['yes', 'no', 'unknown']);

const ApplicantFields = {
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  email: z.email('Enter a valid email address.').max(254),
  phone: text(40),
  role_applied: z.enum(ROLES_APPLIED),
  source: Source,
  referred_by_user: z.string().trim().regex(/^\d{0,15}$/).transform((v) => (v === '' ? null : Number(v))),
  video_url: link('Video'),
  cv_url: link('CV'),
  match_buyer: text(2000),
  match_process: text(2000),
  match_product: text(2000),
  years_experience: Years,
  notes: text(4000),
};
const APPLICANT_KEYS = Object.keys(ApplicantFields);
const read = (formData: FormData, keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, k === 'email' ? normaliseEmail(field(formData, k)) : field(formData, k)]));

async function referrerExists(id: number | null): Promise<boolean> {
  return id === null || (await queryOne('select 1 from users where id = $1', [id])) !== null;
}

/** Add an applicant by hand, at stage "applied". */
export async function addApplicantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object(ApplicantFields).safeParse(read(formData, APPLICANT_KEYS));
  if (!parsed.success) return invalid(parsed.error);
  const a = parsed.data;
  if (!(await referrerExists(a.referred_by_user))) return fail('Check the highlighted fields.', { referred_by_user: 'Choose a person from the list.' });
  const id = await withTransaction((client) =>
    insertApplicant(client, {
      name: a.name, email: a.email, phone: a.phone, source: a.source as never, referredByUser: a.referred_by_user, roleApplied: a.role_applied,
      videoUrl: a.video_url, cvUrl: a.cv_url, matchBuyer: a.match_buyer, matchProcess: a.match_process, matchProduct: a.match_product,
      yearsExperience: a.years_experience, ownerId: user.id, notes: a.notes, viaPublicForm: false,
    }, user.id),
  );
  revalidatePath('/hiring');
  redirect(`/hiring/${id}`);
}

const UpdateInput = z.object({ id: Id, ...ApplicantFields, buyer_met: Met, process_met: Met, product_met: Met });

/** Edit an applicant's details and record what the reviewer found on each of the three matches. */
export async function updateApplicantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('manager', 'exec');
  const parsed = UpdateInput.safeParse(read(formData, ['id', ...APPLICANT_KEYS, 'buyer_met', 'process_met', 'product_met']));
  if (!parsed.success) return invalid(parsed.error);
  const a = parsed.data;
  if (!(await referrerExists(a.referred_by_user))) return fail('Check the highlighted fields.', { referred_by_user: 'Choose a person from the list.' });
  const updated = await query(
    `update applicants set name = $2, email = $3, phone = $4, role_applied = $5, source = $6, referred_by_user = $7, video_url = $8, cv_url = $9,
            match_buyer = $10, match_process = $11, match_product = $12, years_experience = $13, notes = $14, buyer_met = $15, process_met = $16, product_met = $17
      where id = $1`,
    [a.id, a.name, a.email, a.phone, a.role_applied, a.source, a.referred_by_user, a.video_url, a.cv_url, a.match_buyer, a.match_process, a.match_product,
      a.years_experience, a.notes, a.buyer_met, a.process_met, a.product_met],
  );
  if (updated.rowCount === 0) return fail('That applicant no longer exists.');
  revalidatePath(`/hiring/${a.id}`);
  revalidatePath('/hiring');
  return { ok: true, message: 'Saved.' };
}

async function transitionState(id: number) {
  const row = await queryOne<{ stage: Stage; has_video: boolean; skills: boolean; culture: boolean }>(
    `select a.stage, a.video_url is not null as has_video,
            exists (select 1 from applicant_scorecards s where s.applicant_id = a.id and s.kind = 'skills') as skills,
            exists (select 1 from applicant_scorecards s where s.applicant_id = a.id and s.kind = 'culture') as culture
       from applicants a where a.id = $1`,
    [id],
  );
  return row ? { stage: row.stage, hasVideo: row.has_video, hasSkillsScorecard: row.skills, hasCultureForm: row.culture } : null;
}

/** Move an applicant to the next stage of the funnel. Hiring has its own action. */
export async function moveStageAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ id: Id, note: text(1000) }).safeParse({ id: field(formData, 'id'), note: field(formData, 'note') });
  if (!parsed.success) return invalid(parsed.error);
  const state = await transitionState(parsed.data.id);
  if (!state) return fail('That applicant no longer exists.');
  const to = nextStage(state.stage);
  if (!to || to === 'hired') return fail('There is no further stage to move to from here. Hiring is completed by top management below.');
  const check = canMove(user, state, to);
  if (!check.ok) return fail(check.reason);
  await withTransaction(async (client) => {
    // The stage in the where clause keeps two people from moving the same applicant twice.
    const moved = await client.query(`update applicants set stage = $2, ${STAGE_DATE_COLUMN[to]} = now() where id = $1 and stage = $3`, [parsed.data.id, to, state.stage]);
    if (moved.rowCount === 0) return;
    await client.query(`insert into applicant_events (applicant_id, kind, from_stage, to_stage, note, user_id) values ($1, 'stage', $2, $3, $4, $5)`, [parsed.data.id, state.stage, to, parsed.data.note, user.id]);
  });
  revalidatePath(`/hiring/${parsed.data.id}`);
  revalidatePath('/hiring');
  return { ok: true, message: 'Moved to the next stage.' };
}

const CloseInput = z.object({ id: Id, to: z.enum(['rejected', 'withdrawn']), reason: z.string().trim().min(1, 'Give the reason.').max(1000, 'Keep this under 1,000 characters.') });

/** Reject an applicant, or record that they withdrew, with the reason. */
export async function closeApplicationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = CloseInput.safeParse({ id: field(formData, 'id'), to: field(formData, 'to'), reason: field(formData, 'reason') });
  if (!parsed.success) return invalid(parsed.error);
  const { id, to, reason } = parsed.data;
  const state = await transitionState(id);
  if (!state) return fail('That applicant no longer exists.');
  const check = canMove(user, state, to);
  if (!check.ok) return fail(check.reason);
  await withTransaction(async (client) => {
    const moved = await client.query(`update applicants set stage = $2, closed_at = now(), closed_from = $3, closed_reason = $4 where id = $1 and stage = $3`, [id, to, state.stage, reason]);
    if (moved.rowCount === 0) return;
    await client.query(`insert into applicant_events (applicant_id, kind, from_stage, to_stage, note, user_id) values ($1, 'stage', $2, $3, $4, $5)`, [id, state.stage, to, reason, user.id]);
  });
  revalidatePath(`/hiring/${id}`);
  revalidatePath('/hiring');
  return { ok: true, message: to === 'rejected' ? 'Marked as rejected.' : 'Marked as withdrawn.' };
}

export async function addApplicantNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ id: Id, note: z.string().trim().min(1, 'Write the note.').max(2000, 'Keep this under 2,000 characters.') }).safeParse({ id: field(formData, 'id'), note: field(formData, 'note') });
  if (!parsed.success) return invalid(parsed.error);
  if (!(await getApplicant(parsed.data.id))) return fail('That applicant no longer exists.');
  await query(`insert into applicant_events (applicant_id, kind, note, user_id) values ($1, 'note', $2, $3)`, [parsed.data.id, parsed.data.note, user.id]);
  revalidatePath(`/hiring/${parsed.data.id}`);
  return { ok: true, message: 'Note added.' };
}

const Recommendation = z.string().trim().refine((v) => ['', 'advance', 'hold', 'reject'].includes(v)).transform((v) => (v === '' ? null : v));

/** Save the skills-call scorecard. The total is worked out here from the scores, never taken from the form. */
export async function saveSkillsScorecardAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ id: Id, notes: text(4000), recommendation: Recommendation }).safeParse({ id: field(formData, 'id'), notes: field(formData, 'notes'), recommendation: field(formData, 'recommendation') });
  if (!parsed.success) return invalid(parsed.error);
  const applicant = await getApplicant(parsed.data.id);
  if (!applicant) return fail('That applicant no longer exists.');
  const criteria = skillsScorecard(chapter07());
  const keys = criteria.map((c) => c.key);
  const scores = cleanSkillScores(keys, Object.fromEntries(keys.map((key) => [key, formData.get(`score_${key}`)])));
  const fails = skillsFailCriteria(chapter07()).map((f) => f.key).filter((key) => formData.get(`fail_${key}`) === 'on');
  if (Object.keys(scores).length === 0 && fails.length === 0) return fail('Score at least one criterion, or tick the fail criterion that ended the call.');
  const criterionNotes = Object.fromEntries(keys.map((key) => [key, field(formData, `note_${key}`).trim().slice(0, 500)]).filter(([, v]) => v !== ''));
  const result = skillsResult(keys, scores, fails, (await getHiringSettings()).skillsPassMark);
  await query(
    `insert into applicant_scorecards (applicant_id, kind, scores, total, recommendation, reviewer_id, notes)
     values ($1, 'skills', $2::jsonb, $3, $4, $5, $6)
     on conflict (applicant_id, kind) do update
       set scores = excluded.scores, total = excluded.total, recommendation = excluded.recommendation, reviewer_id = excluded.reviewer_id, notes = excluded.notes, updated_at = now()`,
    [applicant.id, JSON.stringify({ scores, fails, notes: criterionNotes }), result.total, parsed.data.recommendation, user.id, parsed.data.notes],
  );
  revalidatePath(`/hiring/${applicant.id}`);
  return { ok: true, message: `Scorecard saved. Total ${result.total} of ${result.max}.` };
}

/** Save the culture-call form: a note per question, the candid feedback given and the reaction. */
export async function saveCultureFormAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z
    .object({ id: Id, feedback: z.string().trim().max(2000), reaction: z.string().trim().max(2000), notes: text(4000), recommendation: Recommendation })
    .safeParse(Object.fromEntries(['id', 'feedback', 'reaction', 'notes', 'recommendation'].map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  const applicant = await getApplicant(parsed.data.id);
  if (!applicant) return fail('That applicant no longer exists.');
  const questions = cultureQuestions(chapter07());
  const answers = Object.fromEntries(questions.map((q) => [q.no, field(formData, `answer_${q.no}`).trim().slice(0, 2000)]).filter(([, v]) => v !== ''));
  if (Object.keys(answers).length === 0) return fail('Write a note for at least one answer.');
  await query(
    `insert into applicant_scorecards (applicant_id, kind, scores, recommendation, reviewer_id, notes)
     values ($1, 'culture', $2::jsonb, $3, $4, $5)
     on conflict (applicant_id, kind) do update
       set scores = excluded.scores, recommendation = excluded.recommendation, reviewer_id = excluded.reviewer_id, notes = excluded.notes, updated_at = now()`,
    [applicant.id, JSON.stringify({ answers, feedback: parsed.data.feedback, reaction: parsed.data.reaction }), parsed.data.recommendation, user.id, parsed.data.notes],
  );
  revalidatePath(`/hiring/${applicant.id}`);
  return { ok: true, message: 'Culture-call form saved.' };
}

/** Save the offer checklist: the ticked items, the start date and the offer's status. */
export async function saveOfferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ id: Id, start_date: OptionalDay, status: z.enum(['draft', 'made', 'accepted', 'declined']) }).safeParse({ id: field(formData, 'id'), start_date: field(formData, 'start_date'), status: field(formData, 'status') });
  if (!parsed.success) return invalid(parsed.error);
  const applicant = await getApplicant(parsed.data.id);
  if (!applicant) return fail('That applicant no longer exists.');
  if (!['offer', 'hired'].includes(applicant.stage)) return fail('The offer checklist opens when the applicant reaches the offer stage.');
  const items = Object.fromEntries(offerChecklist(chapter07()).map((item) => [item.key, formData.get(`item_${item.key}`) === 'on']));
  await query(
    `insert into offers (applicant_id, items, start_date, status, updated_by) values ($1, $2::jsonb, $3, $4, $5)
     on conflict (applicant_id) do update set items = excluded.items, start_date = excluded.start_date, status = excluded.status, updated_by = excluded.updated_by, updated_at = now()`,
    [applicant.id, JSON.stringify(items), parsed.data.start_date, parsed.data.status, user.id],
  );
  revalidatePath(`/hiring/${applicant.id}`);
  return { ok: true, message: 'Offer checklist saved.' };
}

/** A manager (or top management) marks the applicant ready to hire; top management then completes it. */
export async function markReadyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const id = Id.safeParse(field(formData, 'id'));
  if (!id.success) return fail('That applicant was not found.');
  const applicant = await getApplicant(id.data);
  if (!applicant) return fail('That applicant no longer exists.');
  const check = canMarkReady(user, applicant.stage);
  if (!check.ok) return fail(check.reason);
  await withTransaction(async (client) => {
    await client.query(`update applicants set ready_to_hire_at = now(), ready_to_hire_by = $2 where id = $1`, [applicant.id, user.id]);
    await client.query(`insert into applicant_events (applicant_id, kind, note, user_id) values ($1, 'ready', 'Marked ready to hire.', $2)`, [applicant.id, user.id]);
  });
  revalidatePath(`/hiring/${applicant.id}`);
  revalidatePath('/hiring');
  return { ok: true, message: 'Marked ready to hire. Top management completes the hire.' };
}

const HireInput = z.object({
  id: Id,
  role: z.enum(['setter', 'closer', 'manager']),
  managerId: z.string().trim().regex(/^\d{0,15}$/).transform((v) => (v === '' ? null : Number(v))),
});

/**
 * Complete the hire: create an invite for the applicant with the chosen role and manager, and move
 * the applicant to "hired". Top management only. The applicant is linked to the account when the
 * invite is accepted. The link is emailed when email sending is configured, and shown once to copy either way.
 */
export async function hireAction(_prev: LinkState, formData: FormData): Promise<LinkState> {
  const exec = await requireRole('exec');
  const parsed = HireInput.safeParse({ id: field(formData, 'id'), role: field(formData, 'role'), managerId: field(formData, 'managerId') });
  if (!parsed.success) return invalid(parsed.error);
  const applicant = await getApplicant(parsed.data.id);
  if (!applicant) return fail('That applicant no longer exists.');
  // A hired applicant who has not yet accepted can be given a fresh link: the first one is shown only once.
  const reissue = applicant.stage === 'hired';
  const check = reissue ? canReissueInvite(exec, applicant.stage, applicant.user_id !== null) : canHire(exec, applicant.stage);
  if (!check.ok) return fail(check.reason);
  const created = await createInvite(
    { email: normaliseEmail(applicant.email), name: applicant.name, roles: [parsed.data.role], managerId: parsed.data.managerId, createdBy: exec.id },
    async (client, inviteId) => {
      if (reissue) {
        await client.query(`update applicants set invite_id = $2 where id = $1`, [applicant.id, inviteId]);
        await client.query(`insert into applicant_events (applicant_id, kind, note, user_id) values ($1, 'note', $2, $3)`, [applicant.id, `New invite link created as ${parsed.data.role}; the earlier link no longer works.`, exec.id]);
        return;
      }
      // The stage in the where clause keeps a second click from hiring twice.
      const moved = await client.query(`update applicants set stage = 'hired', hired_at = now(), invite_id = $2 where id = $1 and stage = 'offer'`, [applicant.id, inviteId]);
      if (moved.rowCount === 0) throw new Error('The applicant is no longer at the offer stage.');
      await client.query(`insert into applicant_events (applicant_id, kind, from_stage, to_stage, note, user_id) values ($1, 'hired', 'offer', 'hired', $2, $3)`, [applicant.id, `Invite created as ${parsed.data.role}.`, exec.id]);
    },
  );
  if (!created.ok) return fail(created.message, { [created.field]: created.message });
  revalidatePath(`/hiring/${applicant.id}`);
  revalidatePath('/hiring');
  revalidatePath('/admin/users');
  const link = `${await getOrigin()}/invite/${created.token}`;
  const to = normaliseEmail(applicant.email);
  const sent = await sendEmail({ to, ...inviteEmail({ name: applicant.name, link, days: created.expiresInDays, company: (await placeholders()).COMPANY }) });
  return {
    ok: true,
    message: `${reissue ? 'A new invite' : 'Hired. An invite'} was created for ${applicant.email}. ${emailOutcomeText(sent, to)} The link is shown only once.`,
    data: { link, linkLabel: `Invite link for ${applicant.name} (valid for ${created.expiresInDays} days)` },
  };
}

/** The application page's text, the public form's switch, the pass mark and the minimum experience. Top management only. */
export async function saveHiringSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const errors: Record<string, string> = {};
  const settings: Record<string, string> = { 'hiring.public_form_enabled': formData.get('public_form_enabled') === 'on' ? 'true' : 'false' };
  for (const f of PAGE_TEXT_FIELDS) {
    const value = field(formData, f.field).trim();
    if (value.length > 4000) errors[f.field] = `${f.label}: keep this under 4,000 characters.`;
    settings[f.key] = value;
  }
  const passMark = field(formData, 'skills_pass_mark').trim();
  const max = skillsScorecard(chapter07()).length * 5;
  if (!/^\d{0,3}$/.test(passMark) || Number(passMark) > max) errors.skills_pass_mark = `Pass mark: enter a whole number up to ${max}, or leave it empty.`;
  settings['hiring.skills_pass_mark'] = passMark;
  const years = field(formData, 'min_years_experience').trim();
  if (!/^\d{0,2}$/.test(years)) errors.min_years_experience = 'Minimum experience: enter a whole number of years, or leave it empty.';
  settings['hiring.min_years_experience'] = years;
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  await setSettings(settings);
  revalidatePath('/hiring/settings');
  revalidatePath('/apply');
  return { ok: true, message: 'Hiring settings saved.' };
}
