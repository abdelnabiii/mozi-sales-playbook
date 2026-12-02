'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { coachingTemplate } from '@/lib/content-tables';
import { query, queryOne } from '@/lib/db';
import { getManagedRep } from '@/lib/team-data';
import { COACHING_OUTCOMES, TARGET_CELLS } from '@/lib/training';
import { chapter09 } from '@/lib/training-data';

const field = (formData: FormData, name: string) => String(formData.get(name) ?? '');
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date.');
const OptionalDay = z.string().trim().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a date.').transform((v) => (v === '' ? null : v));
const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).transform((v) => (v === '' ? null : v));
const OptionalCount = z.string().trim().regex(/^\d{0,3}$/, 'Enter a whole number, or leave it empty.').transform((v) => (v === '' ? null : Number(v)));
const yesNo = (value: string) => (value === 'yes' || value === 'no' ? value : '');

const PlanInput = z
  .object({
    start_date: Day,
    end_date: Day,
    window_day: OptionalCount,
    window_days: OptionalCount,
    missed: text(500),
    required: text(200),
    actual_last_week: text(200),
    // One behaviour only: a single line.
    behaviour: z.string().trim().min(1, 'Name the one behaviour to change.').max(400, 'Keep this under 400 characters.').refine((v) => !/[\r\n]/.test(v), 'One behaviour only: keep it to a single line.'),
    evidence: text(500),
    outcome: z.string().trim().refine((v) => v === '' || (COACHING_OUTCOMES as readonly string[]).includes(v)).transform((v) => (v === '' ? null : v)),
    extended_to: OptionalDay,
  })
  .refine((v) => v.end_date >= v.start_date, { path: ['end_date'], message: 'The end date is before the start date.' })
  .refine((v) => v.outcome !== 'extended' || v.extended_to !== null, { path: ['extended_to'], message: 'Give the date the plan is extended to.' });

const PLAN_KEYS = ['start_date', 'end_date', 'window_day', 'window_days', 'missed', 'required', 'actual_last_week', 'behaviour', 'evidence', 'outcome', 'extended_to'];

function readJson(formData: FormData) {
  const rows = coachingTemplate(chapter09()).targetRows;
  const targets = Object.fromEntries(rows.map((row) => [row.key, Object.fromEntries(TARGET_CELLS.map((cell) => [cell, field(formData, `${cell}_${row.key}`).trim().slice(0, 40)]))]));
  const commitments = { script_readings: field(formData, 'commit_script_readings').trim().slice(0, 40), role_plays: field(formData, 'commit_role_plays').trim().slice(0, 40) };
  const checkIns = {
    week1: { date: /^\d{4}-\d{2}-\d{2}$/.test(field(formData, 'week1_date')) ? field(formData, 'week1_date') : '', on_track: yesNo(field(formData, 'week1_on_track')), note: field(formData, 'week1_note').trim().slice(0, 1000) },
    week2: { date: /^\d{4}-\d{2}-\d{2}$/.test(field(formData, 'week2_date')) ? field(formData, 'week2_date') : '', targets_met: yesNo(field(formData, 'week2_targets_met')) },
  };
  return { targets, commitments, checkIns };
}

/** Save a two-week coaching plan: a new one for a rep the person manages, or changes to an existing one. */
export async function saveCoachingPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = PlanInput.safeParse(Object.fromEntries(PLAN_KEYS.map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;
  const { targets, commitments, checkIns } = readJson(formData);
  const values = [p.start_date, p.end_date, p.window_day, p.window_days, p.missed, p.required, p.actual_last_week, p.behaviour, p.evidence, JSON.stringify(targets), JSON.stringify(commitments), JSON.stringify(checkIns), p.outcome, p.outcome === 'extended' ? p.extended_to : null];

  const idText = field(formData, 'id');
  if (/^\d{1,15}$/.test(idText)) {
    const plan = await queryOne<{ id: number; rep_id: number }>(`select id, rep_id from coaching_plans where id = $1`, [Number(idText)]);
    if (!plan || !(await getManagedRep(user, plan.rep_id))) return fail('You do not manage the person this plan is for.');
    await query(
      `update coaching_plans set start_date = $2, end_date = $3, window_day = $4, window_days = $5, missed = $6, required = $7, actual_last_week = $8, behaviour = $9, evidence = $10,
              targets = $11::jsonb, commitments = $12::jsonb, check_ins = $13::jsonb, outcome = $14, extended_to = $15, updated_at = now() where id = $1`,
      [plan.id, ...values],
    );
    revalidatePath(`/team/coaching/${plan.id}`);
    revalidatePath('/team/coaching');
    return { ok: true, message: 'Coaching plan saved.' };
  }
  const repId = Number(field(formData, 'rep_id'));
  const rep = Number.isInteger(repId) && repId > 0 ? await getManagedRep(user, repId) : null;
  if (!rep) return fail('Choose a person you manage.', { rep_id: 'Choose a person you manage.' });
  const created = await queryOne<{ id: number }>(
    `insert into coaching_plans (rep_id, manager_id, start_date, end_date, window_day, window_days, missed, required, actual_last_week, behaviour, evidence, targets, commitments, check_ins, outcome, extended_to)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15, $16) returning id`,
    [rep.id, user.id, ...values],
  );
  revalidatePath('/team/coaching');
  redirect(`/team/coaching/${(created as { id: number }).id}`);
}
