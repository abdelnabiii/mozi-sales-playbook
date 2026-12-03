'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import type { AppointmentStatus, Outcome } from '@/lib/appointments';
import { canActOnAppointment, OUTCOMES } from '@/lib/appointments';
import { writeAudit } from '@/lib/audit';
import { requireUser } from '@/lib/auth';
import type { SessionUser } from '@/lib/auth';
import type { AppointmentFull } from '@/lib/closer-data';
import { getAppointment } from '@/lib/closer-data';
import { canCorrectCall, canReverseOptOut, deriveLeadStatus, planCorrection, stateProblem } from '@/lib/corrections';
import { query, withTransaction } from '@/lib/db';
import { getLead, insertAppointment } from '@/lib/lead-data';
import { optOut, reverseOptOut } from '@/lib/opt-out';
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
      `update appointments set status = $2, status_at = now(), held_at = case when $2 = 'held' then now() else null end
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
      const followUpId = await insertAppointment(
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
      // Remembered so a correction away from "next meeting" cancels this follow-up and no other.
      await client.query(`update appointments set created_from_id = $2 where id = $1`, [followUpId, appointment.id]);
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

// ---------- correcting a recorded call ----------

const CorrectionInput = z.object({
  status: z.enum(['scheduled', 'held', 'no_show', 'cancelled'], { message: 'Choose what happened.' }),
  outcome: z.enum(['', ...OUTCOMES], { message: 'Choose one of the four outcomes, or none.' }),
  reason: z.string().trim().min(1, 'Give the reason for the correction.').max(1000, 'Keep the reason under 1,000 characters.'),
  amount: z
    .string()
    .trim()
    .regex(/^(\d{1,9}(\.\d{1,2})?)?$/, 'Enter an amount such as 4200 or 4200.50, or leave it empty.')
    .transform((value) => (value === '' ? null : Number(value))),
  selfGenerated: z.boolean(),
  followUpAt: z.string().trim(),
  decisionMakers: z.boolean(),
  confirmOptOut: z.boolean(),
  confirmContact: z.boolean(),
});

type CorrectionFailure = { error: string; errors?: Record<string, string> };

/**
 * Correct the status and outcome of a call after it was recorded: the closer within 24 hours, the
 * closer's manager or top management at any time, always with a reason. The linked records are kept
 * consistent in the same transaction (see planCorrection): a sale removed or created, a follow-up
 * cancelled or booked, an opt-out applied or reversed, and the lead set to the status its records
 * now give. The correction is written to the audit log with the state before and after.
 */
export async function correctOutcomeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = Id.safeParse(formData.get('appointmentId'));
  const appointment = id.success ? await getAppointment(id.data) : null;
  const right = canCorrectCall(user, appointment, new Date());
  if (!appointment || !right.ok) return fail(right.ok ? NO_ACCESS : right.reason);
  const parsed = CorrectionInput.safeParse({
    status: formData.get('status') ?? undefined,
    outcome: String(formData.get('outcome') ?? ''),
    reason: String(formData.get('reason') ?? ''),
    amount: String(formData.get('amount') ?? ''),
    selfGenerated: formData.get('selfGenerated') === 'on',
    followUpAt: String(formData.get('followUpAt') ?? ''),
    decisionMakers: formData.get('decisionMakers') === 'on',
    confirmOptOut: formData.get('confirmOptOut') === 'on',
    confirmContact: formData.get('confirmContact') === 'on',
  });
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  const after = { status: input.status as AppointmentStatus, outcome: (input.outcome === '' ? null : input.outcome) as Outcome | null };
  const problem = stateProblem(after);
  if (problem) return fail('Check the highlighted fields.', { outcome: problem });
  if (appointment.closer_id === null) return fail('This appointment has no closer.');
  const closerId = appointment.closer_id;
  const followUpAt = input.followUpAt === '' ? null : zonedToUtc(input.followUpAt, await getTimezone());

  const result = await withTransaction(async (client): Promise<CorrectionFailure | { message: string }> => {
    // The lead first, then the call: the same order as booking, so two changes cannot deadlock.
    const leadRow = await client.query(`select status, do_not_contact from leads where id = $1 for update`, [appointment.lead_id]);
    const lead = leadRow.rows[0] as { status: string; do_not_contact: boolean } | undefined;
    if (!lead) return { error: 'The lead no longer exists.' };
    const locked = await client.query(`select status, outcome, outcome_at, held_at from appointments where id = $1 for update`, [appointment.id]);
    const before = locked.rows[0] as { status: AppointmentStatus; outcome: Outcome | null; outcome_at: Date | null; held_at: Date | null };
    if (before.status === 'scheduled') return { error: 'Nothing has been recorded for this call yet.' };
    const plan = planCorrection(before, after);
    if (!plan.changed) return { error: 'That is what is recorded already: nothing to correct.' };

    const wasOptedOut = lead.do_not_contact || lead.status === 'opted_out';
    if (plan.reverseOptOut) {
      if (!canReverseOptOut(user)) return { error: 'Only a manager or top management can reverse an opt-out.', errors: { outcome: 'Changing away from opted out reverses the opt-out: ask your manager or top management.' } };
      if (!input.confirmContact) return { error: 'Check the highlighted fields.', errors: { confirmContact: 'Tick the box to confirm the buyer asked to be contacted again.' } };
    }
    if (plan.applyOptOut && !input.confirmOptOut) return { error: 'Check the highlighted fields.', errors: { confirmOptOut: 'Tick the box to confirm the opt-out.' } };
    if (after.status === 'scheduled' && wasOptedOut && !plan.reverseOptOut) return { error: 'This lead has opted out, so the call cannot go back into the calendar.' };
    if (after.outcome !== null && before.outcome === null) {
      const note = await client.query(`select 1 from call_notes where appointment_id = $1 limit 1`, [appointment.id]);
      if ((note.rowCount ?? 0) === 0) return { error: 'Save or update the call note for this call first. Every outcome needs the note.' };
    }
    if (plan.bookFollowUp) {
      if (!followUpAt) return { error: 'Check the highlighted fields.', errors: { followUpAt: 'Book the next meeting: choose its date and time.' } };
      if (followUpAt.getTime() <= Date.now()) return { error: 'Check the highlighted fields.', errors: { followUpAt: 'The next meeting must be in the future.' } };
    }

    const audit: { before: Record<string, unknown>; after: Record<string, unknown> } = {
      before: { status: before.status, outcome: before.outcome, lead_status: lead.status },
      after: { status: after.status, outcome: after.outcome },
    };

    // The follow-up this call created goes first, so the calendar check below sees the result.
    if (plan.cancelFollowUp) {
      const cancelled = await client.query(
        `update appointments set status = 'cancelled'
          where lead_id = $1 and kind = 'follow_up' and status = 'scheduled'
            and (created_from_id = $2 or (created_from_id is null and booked_at = $3))
          returning id`,
        [appointment.lead_id, appointment.id, before.outcome_at],
      );
      audit.after.follow_ups_cancelled = cancelled.rows.map((row) => row.id);
    }
    if (after.status === 'scheduled' || plan.bookFollowUp) {
      const open = await client.query(`select 1 from appointments where lead_id = $1 and status = 'scheduled' and id <> $2 limit 1`, [appointment.lead_id, appointment.id]);
      if ((open.rowCount ?? 0) > 0) return { error: 'This lead already has a meeting in the calendar. Change that one first.' };
    }

    await client.query(
      `update appointments
          set status = $2, outcome = $3,
              held_at = case when $2 = 'held' then coalesce(held_at, least(now(), scheduled_at)) else null end,
              outcome_at = case when $3::text is null then null else coalesce(outcome_at, now()) end,
              offer_made = case when $2 = 'held' then offer_made else null end
        where id = $1`,
      [appointment.id, after.status, after.outcome],
    );

    if (plan.removeSale) {
      const removed = await client.query(`delete from sales where appointment_id = $1 returning amount, self_generated`, [appointment.id]);
      audit.before.sale = removed.rows[0] ? { amount: removed.rows[0].amount === null ? null : Number(removed.rows[0].amount), self_generated: removed.rows[0].self_generated } : null;
      audit.after.sale = null;
    }
    if (plan.createSale) {
      // The sale is dated to the call, so it lands in the period the call was held in.
      await client.query(
        `insert into sales (lead_id, appointment_id, closer_id, setter_id, amount, self_generated, closed_at)
         select $1, $2, $3, $4, $5, $6, coalesce(a.held_at, now()) from appointments a where a.id = $2`,
        [appointment.lead_id, appointment.id, closerId, appointment.setter_id, input.amount, input.selfGenerated],
      );
      audit.after.sale = { amount: input.amount, self_generated: input.selfGenerated };
    }
    if (plan.bookFollowUp) {
      const followUpId = await insertAppointment(
        { lead_id: appointment.lead_id, setter_id: appointment.setter_id, closer_id: closerId, kind: 'follow_up', booked_by: 'closer', scheduled_at: followUpAt as Date, decision_makers_confirmed: input.decisionMakers },
        client,
      );
      await client.query(`update appointments set created_from_id = $2 where id = $1`, [followUpId, appointment.id]);
      audit.after.follow_up_booked = followUpId;
    }

    // The lead: opted out, or the status its records now give.
    let leadStatus = lead.status;
    if (plan.applyOptOut) {
      await optOut(client, appointment.lead_id);
      leadStatus = 'opted_out';
    } else if (!wasOptedOut || plan.reverseOptOut) {
      const calls = await client.query(`select status, outcome, coalesce(held_at, scheduled_at) as at from appointments where lead_id = $1`, [appointment.lead_id]);
      const sale = await client.query(`select 1 from sales where lead_id = $1 limit 1`, [appointment.lead_id]);
      leadStatus = deriveLeadStatus({ optedOut: false, hasSale: (sale.rowCount ?? 0) > 0, calls: calls.rows });
      if (plan.reverseOptOut) await reverseOptOut(client, appointment.lead_id, leadStatus);
      else await client.query(`update leads set status = $2, closer_id = coalesce(closer_id, $3), updated_at = now() where id = $1`, [appointment.lead_id, leadStatus, closerId]);
    }
    audit.after.lead_status = leadStatus;

    await writeAudit({ actorId: user.id, entity: 'appointment', entityId: appointment.id, action: 'correct_outcome', before: audit.before, after: audit.after, reason: input.reason }, client);
    if (plan.reverseOptOut) {
      await writeAudit({ actorId: user.id, entity: 'lead', entityId: appointment.lead_id, action: 'reverse_opt_out', before: { status: lead.status, do_not_contact: true }, after: { status: leadStatus, do_not_contact: false }, reason: input.reason }, client);
    }
    const parts = [
      plan.removeSale ? 'The linked sale was removed.' : '',
      plan.createSale ? 'A sale was created for this call.' : '',
      plan.cancelFollowUp ? 'The follow-up this call booked was cancelled if it was still in the calendar.' : '',
      plan.bookFollowUp ? 'The follow-up is booked.' : '',
      plan.applyOptOut ? 'The lead is opted out and has left every queue.' : '',
      plan.reverseOptOut ? 'The opt-out was reversed.' : '',
    ].filter(Boolean);
    return { message: `Correction saved. ${parts.join(' ')}`.trim() };
  });
  if ('error' in result) return fail(result.error, result.errors);

  refresh(appointment);
  revalidatePath('/setter');
  revalidatePath('/leaderboard');
  return { ok: true, message: result.message };
}
