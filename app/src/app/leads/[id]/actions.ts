'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { writeAudit } from '@/lib/audit';
import { requireRole, requireUser } from '@/lib/auth';
import { TEST_VALUES, validateBooking } from '@/lib/booking';
import { cadenceMessageKeys } from '@/lib/cadence';
import { query, queryOne, withTransaction } from '@/lib/db';
import { getLeadIfAllowed, getQualification, insertAppointment, isActiveWithRole, testsOf } from '@/lib/lead-data';
import {
  ATTEMPT_CHANNELS,
  ATTEMPT_OUTCOMES,
  cleanEmail,
  isValidEmail,
  isValidPhone,
  MANUAL_STATUSES,
  OUTCOMES_BY_CHANNEL,
  resolveOutcome,
  TIERS,
} from '@/lib/leads';
import { optOut, reverseOptOut } from '@/lib/opt-out';
import { blockingCap } from '@/lib/ramp';
import { loadCapState } from '@/lib/ramp-caps';
import { hasRole, isLeader } from '@/lib/roles';
import { getCadence, getNumber, getTimezone } from '@/lib/settings';
import { HANDOVER_KEY } from '@/lib/templates';
import { zonedToUtc } from '@/lib/time';

const Id = z.coerce.number().int().positive();
const OptionalId = z
  .string()
  .trim()
  .regex(/^\d{0,15}$/)
  .transform((value) => (value === '' ? null : Number(value)));
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .transform((value) => (value === '' ? null : value));
const text = (formData: FormData, name: string) => String(formData.get(name) ?? '');

function refresh(leadId: number) {
  revalidatePath(`/leads/${leadId}`);
  revalidatePath('/closer');
  revalidatePath('/leads');
  revalidatePath('/setter');
}

const NO_ACCESS = 'You do not have access to this lead.';

// ---------- details ----------

const DetailsInput = z.object({
  leadId: Id,
  name: z.string().trim().min(1, 'Enter a name.').max(200),
  email: optionalText(254),
  phone: optionalText(40),
  company: optionalText(200),
  source_detail: optionalText(200),
  tier: z.enum(['', ...TIERS]),
  status: z.string(),
  notes: optionalText(4000),
  setterId: OptionalId,
  closerId: OptionalId,
});

export async function updateLeadAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = DetailsInput.safeParse({
    leadId: formData.get('leadId'),
    name: text(formData, 'name'),
    email: text(formData, 'email'),
    phone: text(formData, 'phone'),
    company: text(formData, 'company'),
    source_detail: text(formData, 'source_detail'),
    tier: text(formData, 'tier'),
    status: text(formData, 'status'),
    notes: text(formData, 'notes'),
    setterId: text(formData, 'setterId'),
    closerId: text(formData, 'closerId'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  const lead = await getLeadIfAllowed(user, input.leadId);
  if (!lead) return fail(NO_ACCESS);

  const email = cleanEmail(input.email);
  const errors: Record<string, string> = {};
  if (email && !isValidEmail(email)) errors.email = 'Enter a valid email address.';
  if (input.phone && !isValidPhone(input.phone)) errors.phone = 'Enter a valid phone number.';

  // Status: only the hand-set statuses, and never on a lead that has opted out.
  let status = lead.status;
  if (input.status !== lead.status) {
    if (lead.status === 'opted_out') errors.status = 'An opted-out lead stays opted out.';
    else if (!(MANUAL_STATUSES as readonly string[]).includes(input.status)) errors.status = 'Choose one of the listed statuses.';
    else status = input.status;
  }

  // Owners: only a manager or top management reassigns a lead.
  let setterId = lead.setter_id;
  let closerId = lead.closer_id;
  if (isLeader(user)) {
    if (formData.has('setterId') && input.setterId !== lead.setter_id) {
      if (input.setterId !== null && !(await isActiveWithRole(input.setterId, 'setter'))) errors.setterId = 'Choose an active setter.';
      else setterId = input.setterId;
    }
    if (formData.has('closerId') && input.closerId !== lead.closer_id) {
      if (input.closerId !== null && !(await isActiveWithRole(input.closerId, 'closer'))) errors.closerId = 'Choose an active closer.';
      else closerId = input.closerId;
    }
  }
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);

  await query(
    `update leads
        set name = $2, email = $3, phone = $4, company = $5, source_detail = $6, tier = $7,
            status = $8, notes = $9, setter_id = $10, closer_id = $11, updated_at = now()
      where id = $1`,
    [lead.id, input.name, email, input.phone, input.company, input.source_detail, input.tier || null, status, input.notes, setterId, closerId],
  );
  refresh(lead.id);
  return { ok: true, message: 'Saved.' };
}

// ---------- contact attempts ----------

const AttemptInput = z.object({
  leadId: Id,
  channel: z.enum(ATTEMPT_CHANNELS),
  outcome: z.enum(ATTEMPT_OUTCOMES),
  minutes: z.coerce.number().int().min(0, 'Minutes cannot be negative.').max(600, 'That is too long for one call.'),
  seconds: z.coerce.number().int().min(0, 'Seconds cannot be negative.').max(59, 'Use 0 to 59 seconds.'),
  note: optionalText(2000),
});

export async function logAttemptAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = AttemptInput.safeParse({
    leadId: formData.get('leadId'),
    channel: formData.get('channel'),
    outcome: formData.get('outcome'),
    minutes: text(formData, 'minutes') || '0',
    seconds: text(formData, 'seconds') || '0',
    note: text(formData, 'note'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const { leadId, channel, note } = parsed.data;
  const lead = await getLeadIfAllowed(user, leadId);
  if (!lead) return fail(NO_ACCESS);
  if (lead.do_not_contact || lead.status === 'opted_out') {
    return fail('This lead has opted out and must not be contacted.');
  }
  if (!OUTCOMES_BY_CHANNEL[channel].includes(parsed.data.outcome)) {
    return fail('Check the highlighted fields.', { outcome: `That outcome does not apply to ${channel === 'call' ? 'a call' : `a ${channel}`}.` });
  }

  const duration = channel === 'call' ? parsed.data.minutes * 60 + parsed.data.seconds : null;
  const minSeconds = await getNumber('conversation_min_seconds');
  const answered = parsed.data.outcome === 'connected' || parsed.data.outcome === 'conversation';
  const outcome = resolveOutcome(channel, parsed.data.outcome, duration, minSeconds);
  const optedOut = outcome === 'opted_out';
  const takeAsSetter = lead.setter_id === null && hasRole(user, 'setter');

  // A rep in ramp at setter gate 1 has a cap on connects a day. Once it is reached, a call that
  // connected cannot be logged for the rest of the day unless a manager lifts the cap. Dials that
  // did not connect, messages and opt-outs are still recorded.
  if (channel === 'call' && (outcome === 'connected' || outcome === 'conversation')) {
    const cap = blockingCap((await loadCapState(user.id, await getTimezone())).lines, 'connects');
    if (cap) return fail(cap.message, { outcome: 'The connect cap for today is reached.' });
  }

  await withTransaction(async (client) => {
    await client.query(
      `insert into contact_attempts (lead_id, user_id, channel, outcome, duration_seconds, note)
       values ($1, $2, $3, $4, $5, $6)`,
      [lead.id, user.id, channel, outcome, channel === 'call' && (duration ?? 0) > 0 ? duration : null, note],
    );
    if (optedOut) {
      await optOut(client, lead.id);
    } else {
      await client.query(
        `update leads
            set status = case when status = 'new' then 'working' else status end,
                setter_id = case when $2::boolean and setter_id is null then $3::bigint else setter_id end,
                updated_at = now()
          where id = $1`,
        [lead.id, takeAsSetter, user.id],
      );
    }
  });

  refresh(lead.id);
  if (optedOut) return { ok: true, message: 'Logged. The lead is marked opted out and has left every queue.' };
  if (outcome === 'conversation') {
    return { ok: true, message: `Logged as a conversation (a call of ${Math.round(minSeconds / 60)} minutes or more). Write the call note before the next dial.` };
  }
  if (answered && parsed.data.outcome === 'conversation') {
    return { ok: true, message: `Logged as connected: a conversation is a call of at least ${minSeconds} seconds.` };
  }
  return { ok: true, message: 'Logged.' };
}

// ---------- qualification ----------

const QualificationInput = z.object({
  leadId: Id,
  budget: z.enum(TEST_VALUES),
  authority: z.enum(TEST_VALUES),
  need: z.enum(TEST_VALUES),
  timing: z.enum(TEST_VALUES),
  deal_breaker: optionalText(1000),
  notes: optionalText(4000),
});

export async function saveQualificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = QualificationInput.safeParse({
    leadId: formData.get('leadId'),
    budget: formData.get('budget') ?? 'unknown',
    authority: formData.get('authority') ?? 'unknown',
    need: formData.get('need') ?? 'unknown',
    timing: formData.get('timing') ?? 'unknown',
    deal_breaker: text(formData, 'deal_breaker'),
    notes: text(formData, 'notes'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const q = parsed.data;
  const lead = await getLeadIfAllowed(user, q.leadId);
  if (!lead) return fail(NO_ACCESS);

  await query(
    `insert into qualifications (lead_id, budget, authority, need, timing, deal_breaker, notes, user_id, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now())
     on conflict (lead_id) do update
       set budget = excluded.budget, authority = excluded.authority, need = excluded.need, timing = excluded.timing,
           deal_breaker = excluded.deal_breaker, notes = excluded.notes, user_id = excluded.user_id, updated_at = now()`,
    [lead.id, q.budget, q.authority, q.need, q.timing, q.deal_breaker, q.notes, user.id],
  );
  refresh(lead.id);
  return { ok: true, message: 'Qualification saved.' };
}

// ---------- booking ----------

const BookingInput = z.object({
  leadId: Id,
  closerId: z.coerce.number({ message: 'Choose a closer.' }).int().positive('Choose a closer.'),
  scheduledAt: z.string().trim().min(1, 'Choose a date and time.'),
  bookedBy: z.enum(['setter', 'buyer', 'closer']),
  decisionMakers: z.boolean(),
  override: z.boolean(),
});

export async function bookAppointmentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = BookingInput.safeParse({
    leadId: formData.get('leadId'),
    closerId: text(formData, 'closerId') || undefined,
    scheduledAt: text(formData, 'scheduledAt'),
    bookedBy: formData.get('bookedBy') ?? 'setter',
    decisionMakers: formData.get('decisionMakers') === 'on',
    override: formData.get('override') === 'on',
  });
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  const lead = await getLeadIfAllowed(user, input.leadId);
  if (!lead) return fail(NO_ACCESS);
  if (lead.do_not_contact || lead.status === 'opted_out') return fail('This lead has opted out and cannot be booked.');
  if (lead.status === 'won') return fail('This lead is already a customer.');

  const [zone, maxDays, qualification] = await Promise.all([getTimezone(), getNumber('booking_max_days'), getQualification(lead.id)]);
  const scheduledAt = zonedToUtc(input.scheduledAt, zone);
  const check = validateBooking({
    scheduledAt,
    now: new Date(),
    zone,
    maxDays,
    qualification: testsOf(qualification),
    decisionMakersConfirmed: input.decisionMakers,
    canOverride: isLeader(user),
    override: input.override,
  });
  if (!check.ok || !scheduledAt) {
    const errors: Record<string, string> = {};
    for (const issue of check.errors) {
      const field =
        issue.code === 'decision_makers' ? 'decisionMakers' : issue.code === 'tests_unknown' || issue.code === 'budget_no' ? 'qualification' : 'scheduledAt';
      errors[field] = errors[field] ? `${errors[field]} ${issue.message}` : issue.message;
    }
    return fail('Not booked. ' + check.errors.map((issue) => issue.message).join(' '), errors);
  }
  if (!(await isActiveWithRole(input.closerId, 'closer'))) {
    return fail('Check the highlighted fields.', { closerId: 'Choose an active closer.' });
  }

  // Ramp caps: the set counts for the setter it is credited to (setter gate 2), and a closer's
  // own booking counts as a self-set (closer gate 1). An appointment the buyer booked is not capped.
  const creditedSetter = lead.setter_id ?? (hasRole(user, 'setter') ? user.id : null);
  if (input.bookedBy === 'setter' && creditedSetter !== null) {
    const cap = blockingCap((await loadCapState(creditedSetter, zone)).lines, 'sets');
    if (cap) return fail(`Not booked. ${cap.message}`, { bookedBy: 'The set cap for today is reached.' });
  }
  if (input.bookedBy === 'closer') {
    const cap = blockingCap((await loadCapState(input.closerId, zone)).lines, 'self_sets');
    if (cap) return fail(`Not booked. ${cap.message}`, { bookedBy: 'The self-set cap for today is reached.' });
  }

  const result = await withTransaction(async (client) => {
    // Lock the lead so two people cannot book it at once.
    await client.query('select 1 from leads where id = $1 for update', [lead.id]);
    const open = await client.query(
      `select 1 from appointments where lead_id = $1 and status = 'scheduled' and scheduled_at > now() limit 1`,
      [lead.id],
    );
    if ((open.rowCount ?? 0) > 0) return { taken: true as const };
    const setterId = lead.setter_id ?? (hasRole(user, 'setter') ? user.id : null);
    const id = await insertAppointment(
      {
        lead_id: lead.id,
        setter_id: setterId,
        closer_id: input.closerId,
        kind: 'first',
        booked_by: input.bookedBy,
        scheduled_at: scheduledAt,
        decision_makers_confirmed: true,
      },
      client,
    );
    await client.query(`update leads set status = 'set', closer_id = $2, setter_id = $3, updated_at = now() where id = $1`, [
      lead.id,
      input.closerId,
      setterId,
    ]);
    return { taken: false as const, id };
  });
  if (result.taken) return fail('This lead already has an appointment in the calendar. Change that one instead of booking another.');

  refresh(lead.id);
  const warnings = check.warnings.map((issue) => issue.message).join(' ');
  return { ok: true, message: `Booked. The lead is now set.${warnings ? ` ${warnings}` : ''} Send the handover message now.` };
}

// ---------- messages ----------

const MessageInput = z.object({
  leadId: Id,
  templateKey: z.string().regex(/^[a-z0-9_]{1,40}$/),
  appointmentId: OptionalId,
});

/** Record that the rep has sent a message the app showed as due. The app itself sends nothing. */
export async function markMessageSentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = MessageInput.safeParse({
    leadId: formData.get('leadId'),
    templateKey: formData.get('templateKey'),
    appointmentId: text(formData, 'appointmentId'),
  });
  if (!parsed.success) return fail('That message is not recognised.');
  const { leadId, templateKey, appointmentId } = parsed.data;
  const lead = await getLeadIfAllowed(user, leadId);
  if (!lead) return fail(NO_ACCESS);
  if (lead.do_not_contact || lead.status === 'opted_out') return fail('This lead has opted out and must not be contacted.');

  if (templateKey === HANDOVER_KEY) {
    if (appointmentId === null) return fail('The handover message belongs to an appointment.');
    const appointment = await queryOne('select 1 from appointments where id = $1 and lead_id = $2', [appointmentId, leadId]);
    if (!appointment) return fail('That appointment does not belong to this lead.');
  } else if (!cadenceMessageKeys(await getCadence()).includes(templateKey) || appointmentId !== null) {
    return fail('That message is not recognised.');
  }

  await query(
    `insert into message_log (lead_id, appointment_id, user_id, template_key)
     select $1, $2::bigint, $3, $4
      where not exists (
        select 1 from message_log
         where lead_id = $1 and template_key = $4 and appointment_id is not distinct from $2::bigint)`,
    [leadId, appointmentId, user.id, templateKey],
  );
  refresh(leadId);
  return { ok: true, message: 'Marked as sent.' };
}

// ---------- opt-out ----------

const OptOutInput = z.object({ leadId: Id, confirm: z.literal('on', { message: 'Tick the box to confirm.' }) });

export async function optOutAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = OptOutInput.safeParse({ leadId: formData.get('leadId'), confirm: formData.get('confirm') ?? '' });
  if (!parsed.success) return invalid(parsed.error);
  const lead = await getLeadIfAllowed(user, parsed.data.leadId);
  if (!lead) return fail(NO_ACCESS);
  await withTransaction((client) => optOut(client, lead.id));
  refresh(lead.id);
  return { ok: true, message: 'Marked opted out and do not contact. The lead has left every queue.' };
}

// ---------- reversing an opt-out ----------

const ReverseInput = z.object({
  leadId: Id,
  reason: z.string().trim().min(1, 'Give the reason.').max(1000, 'Keep the reason under 1,000 characters.'),
  confirm: z.literal('on', { message: 'Tick the box to confirm the buyer asked to be contacted again.' }),
});

/**
 * Reverse an opt-out. A manager or top management only, with a reason and a confirmation that the
 * buyer asked to be contacted again. The lead returns to the status it had when it opted out;
 * appointments the opt-out cancelled stay cancelled. Written to the audit log.
 */
export async function reverseOptOutAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = ReverseInput.safeParse({ leadId: formData.get('leadId'), reason: text(formData, 'reason'), confirm: formData.get('confirm') ?? '' });
  if (!parsed.success) return invalid(parsed.error);
  const lead = await getLeadIfAllowed(user, parsed.data.leadId);
  if (!lead) return fail(NO_ACCESS);
  if (!lead.do_not_contact && lead.status !== 'opted_out') return fail('This lead is not opted out.');
  const result = await withTransaction(async (client) => {
    const change = await reverseOptOut(client, lead.id);
    if (!change) return null;
    await writeAudit(
      { actorId: user.id, entity: 'lead', entityId: lead.id, action: 'reverse_opt_out', before: { status: change.before, do_not_contact: true }, after: { status: change.after, do_not_contact: false }, reason: parsed.data.reason },
      client,
    );
    return change;
  });
  if (!result) return fail('The lead no longer exists.');
  refresh(lead.id);
  return { ok: true, message: 'The opt-out is reversed. The lead can be contacted again; anything the opt-out cancelled stays cancelled.' };
}

// ---------- test leads ----------

const TestInput = z.object({ leadId: Id, isTest: z.enum(['true', 'false']) });

/**
 * Mark or unmark a lead as a test. A manager or top management only. A test lead, with its
 * attempts, appointments and sales, is left out of every metric. Written to the audit log.
 */
export async function setTestLeadAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = TestInput.safeParse({ leadId: formData.get('leadId'), isTest: formData.get('isTest') });
  if (!parsed.success) return fail('That lead was not found.');
  const lead = await getLeadIfAllowed(user, parsed.data.leadId);
  if (!lead) return fail(NO_ACCESS);
  const isTest = parsed.data.isTest === 'true';
  if (lead.is_test === isTest) return { ok: true, message: isTest ? 'Already marked as a test lead.' : 'This lead is not marked as a test.' };
  await withTransaction(async (client) => {
    await client.query(`update leads set is_test = $2, updated_at = now() where id = $1`, [lead.id, isTest]);
    await writeAudit({ actorId: user.id, entity: 'lead', entityId: lead.id, action: isTest ? 'mark_test' : 'unmark_test', before: { is_test: lead.is_test }, after: { is_test: isTest }, reason: null }, client);
  });
  refresh(lead.id);
  revalidatePath('/leaderboard');
  revalidatePath('/team');
  return { ok: true, message: isTest ? 'Marked as a test lead. Its activity no longer counts in any metric.' : 'Test mark removed. Its activity counts again.' };
}
