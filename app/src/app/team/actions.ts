'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { writeAudit } from '@/lib/audit';
import { requireRole, requireUser } from '@/lib/auth';
import { managerChecklist, scorecardCriteria } from '@/lib/content-tables';
import { query, queryOne, withTransaction } from '@/lib/db';
import { METRIC_KEYS } from '@/lib/funnel';
import { CAP_KINDS, CAPS, isGate, nextGate } from '@/lib/ramp';
import { isExec } from '@/lib/roles';
import { cleanScores, weakestStage } from '@/lib/scorecard';
import { getTimezone } from '@/lib/settings';
import { chapterMarkdown, getManagedRep, listReps, tracksOf } from '@/lib/team-data';
import { dayKey } from '@/lib/time';

const Id = z.coerce.number().int().positive();
const DayText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date.');
const OptionalDay = z.string().trim().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a date.').transform((v) => (v === '' ? null : v));
const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).transform((v) => (v === '' ? null : v));
const oneLine = (label: string, max = 300) =>
  z.string().trim().min(1, `${label} is needed.`).max(max, `Keep this under ${max} characters.`).refine((v) => !/[\r\n]/.test(v), 'One only: keep it to a single line.');
const field = (formData: FormData, name: string) => String(formData.get(name) ?? '');

// ---------- ramp gates ----------

const GateInput = z.object({ rep_id: Id, track: z.enum(['setter', 'closer']), gate: z.string(), note: text(500) });

/** Mark a ramp gate cleared for a rep. Records who cleared it and when. */
export async function clearGateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = GateInput.safeParse({ rep_id: field(formData, 'rep_id'), track: field(formData, 'track'), gate: field(formData, 'gate'), note: field(formData, 'note') });
  if (!parsed.success) return invalid(parsed.error);
  const { rep_id, track, gate, note } = parsed.data;
  const rep = await getManagedRep(user, rep_id);
  if (!rep) return fail('You do not manage this person.');
  if (!tracksOf(rep).includes(track) || !isGate(track, gate)) return fail('That gate does not apply to this person.');
  const started = await withTransaction(async (client) => {
    const existing = await client.query(`select status from ramp_status where user_id = $1 and track = $2 and gate = $3 for update`, [rep.id, track, gate]);
    await client.query(
      `insert into ramp_status (user_id, track, gate, status, cleared_at, cleared_by, note)
       values ($1, $2, $3, 'cleared', now(), $4, $5)
       on conflict (user_id, track, gate) do update
         set status = 'cleared', cleared_at = now(), cleared_by = excluded.cleared_by, note = excluded.note`,
      [rep.id, track, gate, user.id, note],
    );
    // A rep whose ramp record was active at this gate moves on to the next one, with its cap.
    const next = nextGate(track, gate);
    if (existing.rows[0]?.status !== 'in_progress' || next === null) return null;
    await client.query(`insert into ramp_status (user_id, track, gate, status) values ($1, $2, $3, 'in_progress') on conflict (user_id, track, gate) do nothing`, [rep.id, track, next]);
    return next;
  });
  revalidatePath(`/team/${rep.id}`);
  revalidatePath('/team/ramp');
  revalidatePath('/setter');
  if (started) return { ok: true, message: 'Gate marked cleared. The ramp record moves to the next gate.' };
  revalidatePath(`/team/${rep.id}`);
  revalidatePath('/team/ramp');
  return { ok: true, message: 'Gate marked cleared.' };
}

/** Undo a gate marked cleared by mistake, or end an active ramp record at a gate (which ends its cap). The record is removed. */
export async function reopenGateAction(formData: FormData): Promise<void> {
  const user = await requireRole('manager', 'exec');
  const parsed = GateInput.safeParse({ rep_id: field(formData, 'rep_id'), track: field(formData, 'track'), gate: field(formData, 'gate'), note: '' });
  if (!parsed.success) return;
  const rep = await getManagedRep(user, parsed.data.rep_id);
  if (!rep) return;
  await query(`delete from ramp_status where user_id = $1 and track = $2 and gate = $3`, [rep.id, parsed.data.track, parsed.data.gate]);
  revalidatePath(`/team/${rep.id}`);
  revalidatePath('/team/ramp');
  revalidatePath('/setter');
}

/** The gates that carry a cap the app enforces: setter gate 1, setter gate 2 and closer gate 1. */
const isCappedGate = (track: string, gate: string) => CAP_KINDS.some((kind) => CAPS[kind].track === track && CAPS[kind].gate === gate);

/**
 * Start a rep's ramp record at a gate. While the record is active (not cleared) the gate's cap is
 * enforced: the setter queue and the attempt and booking forms stop at it. A rep with no ramp
 * record is never capped.
 */
export async function startGateAction(formData: FormData): Promise<void> {
  const user = await requireRole('manager', 'exec');
  const parsed = GateInput.safeParse({ rep_id: field(formData, 'rep_id'), track: field(formData, 'track'), gate: field(formData, 'gate'), note: '' });
  if (!parsed.success) return;
  const { track, gate } = parsed.data;
  const rep = await getManagedRep(user, parsed.data.rep_id);
  if (!rep || !tracksOf(rep).includes(track) || !isGate(track, gate) || !isCappedGate(track, gate)) return;
  // A cleared gate stays cleared: "Undo" first if it was marked by mistake.
  await query(`insert into ramp_status (user_id, track, gate, status) values ($1, $2, $3, 'in_progress') on conflict (user_id, track, gate) do nothing`, [rep.id, track, gate]);
  revalidatePath(`/team/${rep.id}`);
  revalidatePath('/team/ramp');
  revalidatePath('/setter');
}

const OverrideInput = z.object({ rep_id: Id, reason: z.string().trim().min(1, 'Give the reason for lifting the cap.').max(500, 'Keep the reason under 500 characters.') });

/**
 * Lift a rep's ramp caps for today. The rep's manager or top management only, with a reason. One
 * override covers one rep for one day in the team's time zone, and is written to the audit log.
 */
export async function overrideCapAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = OverrideInput.safeParse({ rep_id: field(formData, 'rep_id'), reason: field(formData, 'reason') });
  if (!parsed.success) return invalid(parsed.error);
  const rep = await getManagedRep(user, parsed.data.rep_id);
  if (!rep) return fail('You do not manage this person.');
  const day = dayKey(new Date(), await getTimezone());
  const created = await withTransaction(async (client) => {
    const inserted = await client.query(
      `insert into ramp_cap_overrides (user_id, day, granted_by, reason) values ($1, $2, $3, $4) on conflict (user_id, day) do nothing returning id`,
      [rep.id, day, user.id, parsed.data.reason],
    );
    if ((inserted.rowCount ?? 0) === 0) return false;
    await writeAudit({ actorId: user.id, entity: 'user', entityId: rep.id, action: 'ramp_cap_override', before: { overridden: false, day }, after: { overridden: true, day }, reason: parsed.data.reason }, client);
    return true;
  });
  revalidatePath(`/team/${rep.id}`);
  revalidatePath('/setter');
  revalidatePath('/closer');
  return created ? { ok: true, message: `The ramp caps are lifted for ${rep.name} for today.` } : { ok: true, message: `The ramp caps were already lifted for ${rep.name} today.` };
}

// ---------- pipeline inspection ----------

const ReviewInput = z.object({
  lead_id: Id,
  what_happened: text(2000),
  last_contact: text(500),
  next_step: z.string().trim().min(1, 'Give the next step.').max(1000, 'Keep this under 1,000 characters.'),
  owner_id: Id,
  due_date: DayText,
});

/** Save the three questions for one stalled deal, with the owner and the due date. */
export async function savePipelineReviewAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = ReviewInput.safeParse(Object.fromEntries(['lead_id', 'what_happened', 'last_contact', 'next_step', 'owner_id', 'due_date'].map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  const r = parsed.data;
  // The lead must belong to a rep this person manages.
  const lead = await queryOne<{ id: number }>(
    `select l.id from leads l left join users s on s.id = l.setter_id left join users c on c.id = l.closer_id
      where l.id = $1 and ($2::boolean or s.manager_id = $3 or c.manager_id = $3)`,
    [r.lead_id, isExec(user), user.id],
  );
  if (!lead) return fail('That lead is not in your team.');
  const owners = [user.id, ...(await listReps(user)).map((rep) => rep.id)];
  if (!owners.includes(r.owner_id)) return fail('Choose an owner from your team.', { owner_id: 'Choose an owner from your team.' });
  await query(
    `insert into pipeline_reviews (lead_id, reviewer_id, what_happened, last_contact, next_step, owner_id, due_date) values ($1, $2, $3, $4, $5, $6, $7)`,
    [r.lead_id, user.id, r.what_happened, r.last_contact, r.next_step, r.owner_id, r.due_date],
  );
  revalidatePath('/team/pipeline');
  revalidatePath('/team/today');
  return { ok: true, message: 'Review saved.' };
}

// ---------- call review ----------

const ScorecardInput = z.object({
  appointment_id: z.string().trim(),
  recording_url: z.string().trim().max(2000),
  rep_id: z.string().trim(),
  behaviour: oneLine('One behaviour to change'),
  notes: text(4000),
});

/** Save a scorecard. The weakest stage is worked out here from the scores, never taken from the form. */
export async function saveScorecardAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = ScorecardInput.safeParse(Object.fromEntries(['appointment_id', 'recording_url', 'rep_id', 'behaviour', 'notes'].map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  let repId: number;
  let appointmentId: number | null = null;
  let url: string | null = null;
  if (/^\d{1,15}$/.test(input.appointment_id)) {
    const appointment = await queryOne<{ id: number; closer_id: number | null; recording_url: string | null }>(
      `select id, closer_id, recording_url from appointments where id = $1`,
      [Number(input.appointment_id)],
    );
    if (!appointment || appointment.closer_id === null) return fail('That appointment was not found.');
    repId = appointment.closer_id;
    appointmentId = appointment.id;
    url = appointment.recording_url;
  } else {
    if (!/^https?:\/\/\S+$/i.test(input.recording_url)) return fail('Give a recording link starting with http:// or https://.');
    if (!/^\d{1,15}$/.test(input.rep_id)) return fail('Choose whose call this is.', { rep_id: 'Choose whose call this is.' });
    repId = Number(input.rep_id);
    url = input.recording_url;
  }
  const rep = await getManagedRep(user, repId);
  if (!rep) return fail('You do not manage the person who took this call.');

  const criteria = scorecardCriteria(chapterMarkdown('10'));
  const raw = Object.fromEntries(criteria.map((c) => [c.key, formData.get(`score_${c.key}`)]));
  const scores = cleanScores(criteria, raw);
  if (Object.keys(scores).length === 0) return fail('Score at least one line.');
  const weakest = weakestStage(criteria, scores);
  const row = await queryOne<{ id: number }>(
    `insert into scorecards (appointment_id, recording_url, rep_id, reviewer_id, scores, weakest_stage, behaviour, notes)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) returning id`,
    [appointmentId, url, rep.id, user.id, JSON.stringify(scores), weakest, input.behaviour, input.notes],
  );
  revalidatePath('/team/reviews');
  revalidatePath(`/team/${rep.id}`);
  redirect(`/team/reviews/${row?.id}`);
}

// ---------- one-to-ones ----------

/** Create the record for a one-to-one and open it. */
export async function createOneToOneAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = z.object({ rep_id: Id, meeting_date: DayText }).safeParse({ rep_id: field(formData, 'rep_id'), meeting_date: field(formData, 'meeting_date') });
  if (!parsed.success) return invalid(parsed.error);
  const rep = await getManagedRep(user, parsed.data.rep_id);
  if (!rep) return fail('You do not manage this person.');
  const row = await queryOne<{ id: number }>(
    `insert into one_to_ones (rep_id, manager_id, meeting_date) values ($1, $2, $3) returning id`,
    [rep.id, user.id, parsed.data.meeting_date],
  );
  revalidatePath('/team/one-to-ones');
  redirect(`/team/one-to-ones/${row?.id}`);
}

const PrepInput = z.object({ id: Id, personal_note: text(2000), last_focus_result: text(2000), rep_calls: text(2000) });

/** Part A of the template: the rep's own preparation, open until the manager completes the record. */
export async function saveOneToOnePrepAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = PrepInput.safeParse(Object.fromEntries(['id', 'personal_note', 'last_focus_result', 'rep_calls'].map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;
  const { rowCount } = await query(
    `update one_to_ones set personal_note = $3, last_focus_result = $4, rep_calls = $5, rep_prepared_at = now(), updated_at = now()
      where id = $1 and rep_id = $2 and status = 'scheduled'`,
    [p.id, user.id, p.personal_note, p.last_focus_result, p.rep_calls],
  );
  if (rowCount === 0) return fail('This one-to-one is not yours, or it has already been completed.');
  revalidatePath(`/team/one-to-ones/${p.id}`);
  return { ok: true, message: 'Preparation saved.' };
}

const ACTION_ROWS = 4;
const OneToOneInput = z.object({
  id: Id,
  meeting_date: DayText,
  data_notes: text(4000),
  // One metric and one behaviour only: a single choice and a single line.
  focus_metric: z.enum(METRIC_KEYS, { message: 'Choose one metric.' }),
  focus_behaviour: oneLine('The one behaviour'),
  done_looks_like: text(2000),
  expected_result: text(500),
  complete: z.boolean(),
});

/** Parts B and C: the manager's notes, the one metric and one behaviour, and the action items. */
export async function saveOneToOneAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  if (formData.getAll('focus_metric').length > 1) return fail('Choose one metric only.', { focus_metric: 'Choose one metric only.' });
  const parsed = OneToOneInput.safeParse({
    ...Object.fromEntries(['id', 'meeting_date', 'data_notes', 'focus_metric', 'focus_behaviour', 'done_looks_like', 'expected_result'].map((k) => [k, field(formData, k)])),
    complete: formData.get('complete') === 'on',
  });
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  const record = await queryOne<{ rep_id: number }>(`select rep_id from one_to_ones where id = $1`, [v.id]);
  if (!record || !(await getManagedRep(user, record.rep_id))) return fail('You do not manage this person.');
  const items: { owner: 'rep' | 'manager'; action: string; due: string | null }[] = [];
  for (let i = 0; i < ACTION_ROWS; i += 1) {
    const action = field(formData, `action_${i}`).trim().slice(0, 500);
    if (action === '') continue;
    const due = OptionalDay.safeParse(field(formData, `action_due_${i}`));
    if (!due.success || due.data === null) return fail('Every action item needs a due date.', { [`action_due_${i}`]: 'Give a due date.' });
    items.push({ owner: field(formData, `action_owner_${i}`) === 'manager' ? 'manager' : 'rep', action, due: due.data });
  }
  await query(
    `update one_to_ones
        set meeting_date = $2, data_notes = $3, focus_metric = $4, focus_behaviour = $5, done_looks_like = $6, expected_result = $7,
            action_items = $8::jsonb, status = $9, manager_id = coalesce(manager_id, $10), updated_at = now()
      where id = $1`,
    [v.id, v.meeting_date, v.data_notes, v.focus_metric, v.focus_behaviour, v.done_looks_like, v.expected_result, JSON.stringify(items), v.complete ? 'completed' : 'scheduled', user.id],
  );
  revalidatePath(`/team/one-to-ones/${v.id}`);
  revalidatePath('/team/one-to-ones');
  revalidatePath(`/team/${record.rep_id}`);
  return { ok: true, message: v.complete ? 'One-to-one completed.' : 'One-to-one saved.' };
}

// ---------- huddles ----------

const SHOUT_ROWS = 4;
const HuddleInput = z.object({
  day: DayText,
  team: z.enum(['all', 'setters', 'closers']),
  theme: text(200),
  customer_result: text(2000),
  training_focus: text(2000),
  role_play_notes: text(2000),
});

/** Save today's huddle run sheet. One sheet per manager, team and day. */
export async function saveHuddleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = HuddleInput.safeParse(Object.fromEntries(['day', 'team', 'theme', 'customer_result', 'training_focus', 'role_play_notes'].map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  if (v.day !== dayKey(new Date(), await getTimezone())) return fail('That day has ended in the team time zone. Reload the page for today.');
  const shoutOuts: { who: string; behaviour: string }[] = [];
  for (let i = 0; i < SHOUT_ROWS; i += 1) {
    const who = field(formData, `shout_who_${i}`).trim().slice(0, 120);
    const behaviour = field(formData, `shout_behaviour_${i}`).trim().slice(0, 500);
    if (who === '' && behaviour === '') continue;
    // A shout-out names the behaviour, not the result (chapter 10).
    if (who === '' || behaviour === '') return fail('Each shout-out needs a name and the specific behaviour.', { [`shout_behaviour_${i}`]: 'Name the person and the specific behaviour.' });
    shoutOuts.push({ who, behaviour });
  }
  const attendance = (await listReps(user)).map((rep) => ({
    user_id: rep.id,
    present: formData.get(`present_${rep.id}`) === 'on',
    reason: field(formData, `reason_${rep.id}`).trim().slice(0, 200),
  }));
  await query(
    `insert into huddles (day, team, manager_id, theme, shout_outs, customer_result, training_focus, role_play_notes, attendance)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9::jsonb)
     on conflict (day, team, manager_id) do update
       set theme = excluded.theme, shout_outs = excluded.shout_outs, customer_result = excluded.customer_result,
           training_focus = excluded.training_focus, role_play_notes = excluded.role_play_notes, attendance = excluded.attendance, updated_at = now()`,
    [v.day, v.team, user.id, v.theme, JSON.stringify(shoutOuts), v.customer_result, v.training_focus, v.role_play_notes, JSON.stringify(attendance)],
  );
  revalidatePath('/team/huddles');
  return { ok: true, message: 'Huddle sheet saved.' };
}

// ---------- the manager's daily checklist ----------

/** Save the manager's own ticks for today. */
export async function saveManagerChecklistAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const day = dayKey(new Date(), await getTimezone());
  if (field(formData, 'day') !== day) return fail('That day has ended in the team time zone. Reload the page for today.');
  const ticked = managerChecklist(chapterMarkdown('10')).map((item) => item.key).filter((key) => formData.get(`tick_${key}`) === 'on');
  await query(
    `insert into manager_checklists (user_id, day, ticked) values ($1, $2, $3::jsonb)
     on conflict (user_id, day) do update set ticked = excluded.ticked, updated_at = now()`,
    [user.id, day, JSON.stringify(ticked)],
  );
  revalidatePath('/team/today');
  return { ok: true, message: 'Checklist saved.' };
}
