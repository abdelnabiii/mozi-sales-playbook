'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { requireUser } from '@/lib/auth';
import { CHECKLIST_COLUMNS } from '@/lib/daily';
import { query } from '@/lib/db';
import { getTimezone } from '@/lib/settings';
import { dayKey } from '@/lib/time';

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const DAY_OVER = 'That day has ended in the team time zone, so it can no longer be changed. Reload the page for today.';

/** Today in the team's time zone, and whether the form was opened on the same day. */
async function today(formDay: unknown): Promise<{ day: string; same: boolean }> {
  const day = dayKey(new Date(), await getTimezone());
  const parsed = Day.safeParse(formDay);
  return { day, same: parsed.success && parsed.data === day };
}

/** Save the signed-in person's five-item checklist for today. */
export async function saveChecklistAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const { day, same } = await today(formData.get('day'));
  if (!same) return fail(DAY_OVER);
  const values = CHECKLIST_COLUMNS.map((column) => formData.get(column) === 'on');
  await query(
    `insert into daily_checklists (user_id, day, study, role_play, call_review, exercise, dial_block)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (user_id, day) do update
       set study = excluded.study, role_play = excluded.role_play, call_review = excluded.call_review,
           exercise = excluded.exercise, dial_block = excluded.dial_block`,
    [user.id, day, ...values],
  );
  revalidatePath('/daily');
  revalidatePath('/daily/team');
  return { ok: true, message: 'Checklist saved.' };
}

const count = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, `${label}: enter a whole number.`)
    .transform(Number);

const ReportInput = z.object({
  calls_scheduled: count('Calls scheduled'),
  calls_held: count('Calls held'),
  sets_made: count('Sets made'),
  shows: count('Shows'),
  closes: count('Closes'),
  referrals_asked: count('Referrals asked for'),
  referrals_received: count('Referrals received'),
  outcome_closed: count('Tagged closed'),
  outcome_next_meeting: count('Tagged next meeting booked'),
  outcome_pipeline: count('Tagged pipeline'),
  outcome_opted_out: count('Tagged opt-out'),
  // Optional: typed by the rep. The app cannot measure it, because the time between calls is not logged.
  dial_minutes: z
    .string()
    .trim()
    .regex(/^\d{0,4}$/, 'Dial time: enter whole minutes, or leave it empty.')
    .refine((value) => value === '' || Number(value) <= 1440, 'Dial time: a day has 1,440 minutes.')
    .transform((value) => (value === '' ? null : Number(value))),
  notes_updated: z.enum(['yes', 'no'], { message: 'Answer yes or no.' }),
  messages_cleared: z.enum(['yes', 'no'], { message: 'Answer yes or no.' }),
  hardest_call_url: z
    .string()
    .trim()
    .max(2000, 'Keep the link under 2,000 characters.')
    .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'Enter a link starting with http:// or https://.')
    .transform((value) => (value === '' ? null : value)),
  blockers: z
    .string()
    .trim()
    .max(4000, 'Keep this under 4,000 characters.')
    .transform((value) => (value === '' ? null : value)),
});

/** Submit or correct the signed-in person's end-of-day report. One per person per day, editable until midnight team time. */
export async function submitReportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const { day, same } = await today(formData.get('day'));
  if (!same) return fail(DAY_OVER);
  const text = (name: string) => String(formData.get(name) ?? '');
  const parsed = ReportInput.safeParse({
    calls_scheduled: text('calls_scheduled'),
    calls_held: text('calls_held'),
    sets_made: text('sets_made'),
    shows: text('shows'),
    closes: text('closes'),
    referrals_asked: text('referrals_asked'),
    referrals_received: text('referrals_received'),
    outcome_closed: text('outcome_closed') || '0',
    outcome_next_meeting: text('outcome_next_meeting') || '0',
    outcome_pipeline: text('outcome_pipeline') || '0',
    outcome_opted_out: text('outcome_opted_out') || '0',
    dial_minutes: text('dial_minutes'),
    notes_updated: formData.get('notes_updated') ?? undefined,
    messages_cleared: formData.get('messages_cleared') ?? undefined,
    hardest_call_url: text('hardest_call_url'),
    blockers: text('blockers'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const r = parsed.data;
  await query(
    `insert into eod_reports (user_id, day, calls_scheduled, calls_held, sets_made, shows, closes, referrals_asked,
                              referrals_received, notes_updated, messages_cleared, hardest_call_url, blockers, submitted_at,
                              dial_minutes, outcome_closed, outcome_next_meeting, outcome_pipeline, outcome_opted_out)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now(), $14, $15, $16, $17, $18)
     on conflict (user_id, day) do update
       set calls_scheduled = excluded.calls_scheduled, calls_held = excluded.calls_held, sets_made = excluded.sets_made,
           shows = excluded.shows, closes = excluded.closes, referrals_asked = excluded.referrals_asked,
           referrals_received = excluded.referrals_received, notes_updated = excluded.notes_updated,
           messages_cleared = excluded.messages_cleared, hardest_call_url = excluded.hardest_call_url,
           blockers = excluded.blockers, submitted_at = now(), dial_minutes = excluded.dial_minutes,
           outcome_closed = excluded.outcome_closed, outcome_next_meeting = excluded.outcome_next_meeting,
           outcome_pipeline = excluded.outcome_pipeline, outcome_opted_out = excluded.outcome_opted_out`,
    [
      user.id,
      day,
      r.calls_scheduled,
      r.calls_held,
      r.sets_made,
      r.shows,
      r.closes,
      r.referrals_asked,
      r.referrals_received,
      r.notes_updated === 'yes',
      r.messages_cleared === 'yes',
      r.hardest_call_url,
      r.blockers,
      r.dial_minutes,
      r.outcome_closed,
      r.outcome_next_meeting,
      r.outcome_pipeline,
      r.outcome_opted_out,
    ],
  );
  revalidatePath('/daily');
  revalidatePath('/daily/team');
  revalidatePath(`/team/${user.id}`);
  return { ok: true, message: 'End-of-day report submitted. You can correct it until midnight in the team time zone.' };
}
