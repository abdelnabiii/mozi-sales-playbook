'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { canActOnAppointment, OUTCOMES } from '@/lib/appointments';
import { requireUser } from '@/lib/auth';
import type { SessionUser } from '@/lib/auth';
import type { AppointmentFull } from '@/lib/closer-data';
import { getAppointment } from '@/lib/closer-data';
import { query, withTransaction } from '@/lib/db';
import { getLead, insertAppointment } from '@/lib/lead-data';
import { optOut } from '@/lib/opt-out';
import { getTimezone } from '@/lib/settings';
import { zonedToUtc } from '@/lib/time';

const Id = z.coerce.number().int().positive();
const NO_ACCESS = 'Only the closer of this appointment, their manager or top management can change it.';

function refresh(appointment: { id: number; lead_id: number }) {
  revalidatePath(`/appointments/${appointment.id}`);
  revalidatePath(`/leads/${appointment.lead_id}`);
  revalidatePath('/leads');
  revalidatePath('/closer');
  revalidatePath('/daily');
}

/** The appointment when the signed-in person may act on it, otherwise null. */
async function actable(user: SessionUser, id: unknown): Promise<AppointmentFull | null> {
  const parsed = Id.safeParse(id);
  if (!parsed.success) return null;
  const appointment = await getAppointment(parsed.data);
  return appointment && canActOnAppointment(user, appointment) ? appointment : null;
}

// ---------- confirmed ----------

/** The buyer has confirmed: the chasing messages stop; the night-before and morning messages still go. */
export async function markConfirmedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const appointment = await actable(user, formData.get('appointmentId'));
  if (!appointment) return fail(NO_ACCESS);
  if (appointment.status !== 'scheduled') return fail('Only a scheduled appointment can be confirmed.');
  await query(`update appointments set confirmed_at = coalesce(confirmed_at, now()) where id = $1`, [appointment.id]);
  refresh(appointment);
  return { ok: true, message: 'Marked confirmed.' };
}

// ---------- held, no-show, cancelled ----------

const StatusInput = z.object({ status: z.enum(['held', 'no_show', 'cancelled']) });

export async function setStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const appointment = await actable(user, formData.get('appointmentId'));
  if (!appointment) return fail(NO_ACCESS);
  const parsed = StatusInput.safeParse({ status: formData.get('status') });
  if (!parsed.success) return fail('Choose held, no-show or cancelled.');
  const { status } = parsed.data;
  if (appointment.status !== 'scheduled') return fail('This appointment is no longer scheduled.');
  const lead = await getLead(appointment.lead_id);
  if (!lead) return fail('The lead no longer exists.');
  if (status === 'held' && (lead.do_not_contact || lead.status === 'opted_out')) return fail('This lead has opted out.');

  const changed = await withTransaction(async (client) => {
    const updated = await client.query(
      `update appointments set status = $2, held_at = case when $2 = 'held' then now() else null end
        where id = $1 and status = 'scheduled'`,
      [appointment.id, status],
    );
    if ((updated.rowCount ?? 0) === 0) return false;
    // A missed or released slot leaves the buyer with no meeting booked: they join the pipeline group,
    // where the no-show cadence (or, later, re-engagement) is offered.
    if (status !== 'held') {
      await client.query(`update leads set status = 'pipeline', updated_at = now() where id = $1 and status = 'set'`, [appointment.lead_id]);
    }
    return true;
  });
  if (!changed) return fail('This appointment is no longer scheduled.');
  refresh(appointment);
  if (status === 'held') return { ok: true, message: 'Marked held. Update the call note, then record the outcome.' };
  if (status === 'no_show') return { ok: true, message: 'Marked as a no-show. The first no-show message is due now.' };
  return { ok: true, message: 'Appointment cancelled. The buyer is in the pipeline group until rebooked.' };
}

// ---------- outcome ----------

const optionalUrl = z
  .string()
  .trim()
  .max(2000, 'Keep the link under 2,000 characters.')
  .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'Enter a link starting with http:// or https://.')
  .transform((value) => (value === '' ? null : value));

const OutcomeInput = z.object({
  outcome: z.enum(OUTCOMES, { message: 'Choose one of the four outcomes.' }),
  offerMade: z.boolean(),
  recordingUrl: optionalUrl,
  amount: z
    .string()
    .trim()
    .regex(/^(\d{1,9}(\.\d{1,2})?)?$/, 'Enter an amount such as 4200 or 4200.50, or leave it empty.')
    .transform((value) => (value === '' ? null : Number(value))),
  selfGenerated: z.boolean(),
  followUpAt: z.string().trim(),
  decisionMakers: z.boolean(),
  confirmOptOut: z.boolean(),
});

/**
 * Tag the held call with one of the four outcomes. The call note must have been saved or
 * updated for this appointment first.
 *  - closed: a sales row, the lead is won;
 *  - next meeting: the follow-up appointment is booked in the same step;
 *  - pipeline: the lead joins the pipeline group;
 *  - opted out: the shared opt-out, which also cancels anything still in the calendar.
 */
export async function recordOutcomeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const appointment = await actable(user, formData.get('appointmentId'));
  if (!appointment) return fail(NO_ACCESS);
  const parsed = OutcomeInput.safeParse({
    outcome: formData.get('outcome') ?? undefined,
    offerMade: formData.get('offerMade') === 'on',
    recordingUrl: String(formData.get('recordingUrl') ?? ''),
    amount: String(formData.get('amount') ?? ''),
    selfGenerated: formData.get('selfGenerated') === 'on',
    followUpAt: String(formData.get('followUpAt') ?? ''),
    decisionMakers: formData.get('decisionMakers') === 'on',
    confirmOptOut: formData.get('confirmOptOut') === 'on',
  });
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  if (appointment.status !== 'held') return fail('Mark the call held before recording its outcome.');
  if (appointment.outcome) return fail('This call already has an outcome.');
  if (appointment.closer_id === null) return fail('This appointment has no closer.');

  const note = await query(`select 1 from call_notes where appointment_id = $1 limit 1`, [appointment.id]);
  if ((note.rowCount ?? 0) === 0) {
    return fail('Save or update the call note for this call first. Every outcome needs the note.', { note: 'The call note has not been saved for this call.' });
  }

  let followUpAt: Date | null = null;
  if (input.outcome === 'next_meeting') {
    followUpAt = input.followUpAt === '' ? null : zonedToUtc(input.followUpAt, await getTimezone());
    if (!followUpAt) return fail('Check the highlighted fields.', { followUpAt: 'Book the next meeting: choose its date and time.' });
    if (followUpAt.getTime() <= Date.now()) return fail('Check the highlighted fields.', { followUpAt: 'The next meeting must be in the future.' });
  }
  if (input.outcome === 'opted_out' && !input.confirmOptOut) {
    return fail('Check the highlighted fields.', { confirmOptOut: 'Tick the box to confirm the opt-out.' });
  }
  const closerId = appointment.closer_id;

  const result = await withTransaction(async (client) => {
    const locked = await client.query(`select outcome, status from appointments where id = $1 for update`, [appointment.id]);
    if (locked.rows[0]?.status !== 'held' || locked.rows[0]?.outcome) return 'taken' as const;
    await client.query(
      `update appointments set outcome = $2, outcome_at = now(), offer_made = $3, recording_url = $4 where id = $1`,
      [appointment.id, input.outcome, input.offerMade, input.recordingUrl],
    );
    if (input.outcome === 'closed') {
      await client.query(
        `insert into sales (lead_id, appointment_id, closer_id, setter_id, amount, self_generated) values ($1, $2, $3, $4, $5, $6)`,
        [appointment.lead_id, appointment.id, closerId, appointment.setter_id, input.amount, input.selfGenerated],
      );
      await client.query(`update leads set status = 'won', closer_id = $2, updated_at = now() where id = $1`, [appointment.lead_id, closerId]);
    } else if (input.outcome === 'next_meeting') {
      const open = await client.query(`select 1 from appointments where lead_id = $1 and status = 'scheduled' limit 1`, [appointment.lead_id]);
      if ((open.rowCount ?? 0) > 0) return 'booked' as const;
      await insertAppointment(
        {
          lead_id: appointment.lead_id,
          setter_id: appointment.setter_id,
          closer_id: closerId,
          kind: 'follow_up',
          booked_by: 'closer',
          scheduled_at: followUpAt as Date,
          decision_makers_confirmed: input.decisionMakers,
        },
        client,
      );
      await client.query(`update leads set status = 'set', closer_id = $2, updated_at = now() where id = $1`, [appointment.lead_id, closerId]);
    } else if (input.outcome === 'pipeline') {
      await client.query(`update leads set status = 'pipeline', closer_id = $2, updated_at = now() where id = $1`, [appointment.lead_id, closerId]);
    } else {
      await optOut(client, appointment.lead_id);
    }
    return 'ok' as const;
  });
  if (result === 'taken') return fail('This call already has an outcome.');
  if (result === 'booked') return fail('This lead already has a meeting in the calendar. Change that one instead of booking another.');

  refresh(appointment);
  const messages = {
    closed: 'Outcome recorded: closed. The lead is now a customer. Ask for the referral before the call ends, and log it below.',
    next_meeting: 'Outcome recorded: next meeting. The follow-up is booked and sits under priority 2. Send the first nurture message now.',
    pipeline: 'Outcome recorded: pipeline. The lead is in the pipeline group.',
    opted_out: 'Outcome recorded: opted out. The lead has left every queue.',
  } as const;
  return { ok: true, message: messages[input.outcome] };
}

// ---------- the record of the call ----------

const RecordInput = z.object({ offerMade: z.boolean(), recordingUrl: optionalUrl });

/** Correct the recording link or the offer-made flag after the outcome is tagged. */
export async function saveCallRecordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const appointment = await actable(user, formData.get('appointmentId'));
  if (!appointment) return fail(NO_ACCESS);
  const parsed = RecordInput.safeParse({
    offerMade: formData.get('offerMade') === 'on',
    recordingUrl: String(formData.get('recordingUrl') ?? ''),
  });
  if (!parsed.success) return invalid(parsed.error);
  if (appointment.status !== 'held') return fail('Only a held call has a recording and an offer.');
  await query(`update appointments set offer_made = $2, recording_url = $3 where id = $1`, [
    appointment.id,
    parsed.data.offerMade,
    parsed.data.recordingUrl,
  ]);
  refresh(appointment);
  return { ok: true, message: 'Saved.' };
}
