// The closer's message sequences (playbook chapter 06). Pure: given an
// appointment or a lead, the messages already marked as sent and the time now,
// say which step is due. The app sends nothing; the closer sends the message
// and marks it sent, and that entry in message_log moves the sequence on.
//
// Every timing is a setting (settings.ts, SequenceSettings). The defaults are
// the source team's figures; two have no figure in the source and stay empty.
import type { SequenceSettings } from './settings.ts';
import { dayDiff } from './time.ts';

export type SequenceName = 'confirmation' | 'nurture' | 'no_show' | 'reengagement';

export const CONFIRM = {
  T1: 'confirm_t1',
  T2_T4: 'confirm_t2_t4',
  T5: 'confirm_t5',
  T6: 'confirm_t6',
  T7: 'confirm_t7',
  T8: 'confirm_t8',
  T9: 'confirm_t9',
  T10: 'confirm_t10',
} as const;
/** The closer's first reply in the setter's handover thread (chapter 03, "Closer's reply"). */
export const CLOSER_REPLY_KEY = 'closer_reply';
/** Setter-booked appointments get proof matched to the problem on the morning of the call, in place of T9. */
export const MORNING_PROOF_KEY = 'morning_proof';
export const NURTURE_STEPS = 5;
export const REENGAGE_STEPS = 4;
export const nurtureKey = (step: number) => `nurture_${step}`;
export const reengageKey = (step: number) => `reengage_${step}`;
/** Day 0 is the day of the missed call; days 1 and up are the daily contacts that follow. */
export const noShowKey = (day: number) => `noshow_d${day}`;
/** Contacts in the lighter second period, numbered from 1. */
export const noShowWeek2Key = (n: number) => `noshow_w2_${n}`;

const KEY_PATTERNS: [RegExp, SequenceName][] = [
  [/^confirm_(t1|t2_t4|t5|t6|t7|t8|t9|t10)$/, 'confirmation'],
  [/^(closer_reply|morning_proof)$/, 'confirmation'],
  [/^nurture_[1-5]$/, 'nurture'],
  [/^noshow_d\d{1,2}$/, 'no_show'],
  [/^noshow_w2_\d{1,2}$/, 'no_show'],
  [/^reengage_[1-4]$/, 'reengagement'],
];

/** Which sequence a message_log.template_key belongs to, or null when it is not a closer sequence key. */
export function sequenceOf(key: string): SequenceName | null {
  for (const [pattern, name] of KEY_PATTERNS) if (pattern.test(key)) return name;
  return null;
}
export const isSequenceKey = (key: string) => sequenceOf(key) !== null;

export type SeqAppointment = {
  id: number;
  kind: string;
  booked_by: string;
  status: string;
  scheduled_at: Date | string;
  booked_at: Date | string;
  confirmed_at: Date | string | null;
};
export type SeqMessage = { template_key: string; appointment_id: number | null; sent_at: Date | string };
export type SeqAttempt = { channel: string; outcome: string; at: Date | string };

export type DueStep = {
  key: string;
  sequence: SequenceName;
  /** A short name for the row and the card heading. */
  label: string;
  /** Why it is due now. */
  when: string;
  /** Double dial first; the text goes only if the calls are not answered. */
  callFirst: boolean;
  /** Sending this message goes with cancelling the slot (T7). */
  cancelSlot: boolean;
};

export type SequenceStatus = {
  sequence: SequenceName | null;
  /** Ring the buyer now (a new booking not yet called). */
  callNow: boolean;
  due: DueStep[];
  /** What is being waited for, or what to do instead of sending a message. */
  note: string | null;
  /** One line for a list row: "Call now", the first due step, or what is being waited for. */
  summary: string;
};

const HOUR = 60 * 60 * 1000;
const ms = (value: Date | string) => (value instanceof Date ? value : new Date(value)).getTime();

function finish(sequence: SequenceName | null, callNow: boolean, due: DueStep[], note: string | null): SequenceStatus {
  let summary = 'Nothing due now';
  if (callNow) summary = due.length > 0 ? `Call now, then ${due[0].label}` : 'Call now';
  else if (due.length > 0) summary = due.length > 1 ? `${due[0].label} (and ${due.length - 1} more)` : due[0].label;
  else if (note) summary = note;
  return { sequence, callNow, due, note, summary };
}

const step = (
  key: string,
  sequence: SequenceName,
  label: string,
  when: string,
  flags: { callFirst?: boolean; cancelSlot?: boolean } = {},
): DueStep => ({ key, sequence, label, when, callFirst: Boolean(flags.callFirst), cancelSlot: Boolean(flags.cancelSlot) });

type AppointmentInput = {
  appointment: SeqAppointment;
  /** Messages marked as sent for this lead. Only those tied to this appointment count. */
  messages: readonly SeqMessage[];
  /** Contact attempts on the lead; used to tell whether the new booking has been rung yet. */
  attempts?: readonly SeqAttempt[];
  settings: SequenceSettings;
  zone: string;
  now: Date;
};

/**
 * What is due for one appointment:
 *  - scheduled first appointment: the confirmation timeline;
 *  - scheduled follow-up: the five-step nurture;
 *  - no-show: the no-show cadence, then re-engagement;
 *  - held or cancelled: nothing.
 */
export function appointmentSteps(input: AppointmentInput): SequenceStatus {
  const { appointment } = input;
  if (appointment.status === 'scheduled') {
    return appointment.kind === 'follow_up' ? nurtureSteps(input) : confirmationSteps(input);
  }
  if (appointment.status === 'no_show') return noShowSteps(input);
  return finish(null, false, [], null);
}

const PAST = 'The call time has passed: mark it held or no-show';

/**
 * The confirmation timeline for a booked buyer who has not yet spoken to the closer.
 *
 * Buyer-booked (and closer-booked): ring at once; after an unanswered double dial T1,
 * then T2 to T4 together; T5 after `noReplyHours` with no reply; T6 `requestHoursBefore`
 * before the call; T7 with cancellation `cancelHoursBefore` before. Setter-booked: the
 * closer's reply in the handover thread, then T6 and T7 if still unconfirmed.
 * Everyone, confirmed or not: T8 the night before, T9 on the morning (proof matched to
 * the problem for setter-booked appointments) and T10 `reminderHoursBefore` before.
 *
 * `confirmed_at` skips every chasing step. A timed step whose moment had already passed
 * when the appointment was booked is dropped: the playbook says the steps compress for
 * appointments booked within 24 hours.
 */
function confirmationSteps({ appointment: a, messages, attempts = [], settings: s, zone, now }: AppointmentInput): SequenceStatus {
  const sched = ms(a.scheduled_at);
  const booked = ms(a.booked_at);
  const t = now.getTime();
  if (t >= sched) return finish('confirmation', false, [], PAST);

  const sent = (key: string) => messages.some((m) => m.appointment_id === a.id && m.template_key === key);
  const due: DueStep[] = [];
  let note: string | null = null;
  let callNow = false;
  const setterBooked = a.booked_by === 'setter';
  const confirmed = a.confirmed_at !== null;

  const requestAt = sched - s.requestHoursBefore * HOUR;
  const cancelAt = sched - s.cancelHoursBefore * HOUR;
  const noReplyAt = booked + s.noReplyHours * HOUR;
  const requestApplies = booked < requestAt;
  const cancelApplies = booked < cancelAt;
  const noReplyApplies = noReplyAt < (requestApplies ? requestAt : cancelApplies ? cancelAt : sched);
  let released = false;

  if (!confirmed) {
    if (cancelApplies && t >= cancelAt) {
      released = true;
      if (!sent(CONFIRM.T7)) {
        due.push(
          step(CONFIRM.T7, 'confirmation', 'T7: cancel and offer to rebook', `${s.cancelHoursBefore} hours before the call and still unconfirmed`, {
            cancelSlot: true,
          }),
        );
      } else {
        note = 'Cancellation message sent: mark the appointment cancelled unless the buyer has confirmed';
      }
    } else {
      const calls = attempts.filter((x) => x.channel === 'call' && ms(x.at) >= booked).sort((x, y) => ms(x.at) - ms(y.at));
      const lastCall = calls[calls.length - 1];
      const unanswered = Boolean(lastCall && lastCall.outcome === 'no_answer');
      if (setterBooked) {
        if (!sent(CLOSER_REPLY_KEY)) {
          due.push(step(CLOSER_REPLY_KEY, 'confirmation', 'Reply in the handover thread', 'Setter-booked: reply within minutes of the handover'));
        }
      } else if (calls.length === 0) {
        callNow = true;
      }
      if (requestApplies && t >= requestAt && !sent(CONFIRM.T6)) {
        due.push(step(CONFIRM.T6, 'confirmation', 'T6: ask for a one-touch reply', `${s.requestHoursBefore} hours before the call and still unconfirmed`));
      } else if (!setterBooked && calls.length > 0) {
        if (!sent(CONFIRM.T1)) {
          if (unanswered) due.push(step(CONFIRM.T1, 'confirmation', 'T1: text after the unanswered double dial', 'The double dial was not answered'));
          else note = 'You reached the buyer: hold the call now, or mark the appointment confirmed';
        } else if (!sent(CONFIRM.T2_T4)) {
          due.push(step(CONFIRM.T2_T4, 'confirmation', 'T2 to T4: three separate texts', 'Straight after T1, one after another, then wait'));
        } else if (noReplyApplies && t >= noReplyAt && !sent(CONFIRM.T5) && !sent(CONFIRM.T6)) {
          due.push(step(CONFIRM.T5, 'confirmation', 'T5: point back to the earlier message', `${s.noReplyHours} hours after booking with no reply`));
        }
      }
    }
  }

  if (!released) {
    const daysUntil = dayDiff(now, new Date(sched), zone);
    const bookedBeforeCallDay = dayDiff(new Date(booked), new Date(sched), zone) > 0;
    const reminderAt = sched - s.reminderHoursBefore * HOUR;
    if (daysUntil === 1 && !sent(CONFIRM.T8)) {
      due.push(step(CONFIRM.T8, 'confirmation', 'T8: night before', 'The call is tomorrow; this one goes to everyone'));
    }
    if (daysUntil === 0) {
      const morningKey = setterBooked ? MORNING_PROOF_KEY : CONFIRM.T9;
      if (t < reminderAt) {
        if (bookedBeforeCallDay && !sent(morningKey)) {
          due.push(
            setterBooked
              ? step(MORNING_PROOF_KEY, 'confirmation', 'Morning proof message', 'Morning of the call: proof matched to the problem')
              : step(CONFIRM.T9, 'confirmation', 'T9: morning of the call', 'The call is today; this one goes to everyone'),
          );
        }
      } else if (booked < reminderAt && !sent(CONFIRM.T10)) {
        const hours = s.reminderHoursBefore;
        due.push(step(CONFIRM.T10, 'confirmation', 'T10: short reminder', hours === 1 ? 'One hour before the call' : `${hours} hours before the call`));
      }
    }
  }
  if (due.length === 0 && !callNow && note === null) {
    note = confirmed ? 'Confirmed: reminders follow the night before and on the day' : 'Waiting for a reply; the next message follows on the timeline';
  }
  return finish('confirmation', callNow, due, note);
}

/**
 * Between-call nurture for a booked follow-up: five steps and no more.
 *  1 straight after the call; 2 proof matched to the objection; 3 "3 days out";
 *  4 the night before; 5 the morning of the next meeting.
 *
 * The source is unclear on step 3: "3 days out" may mean three days before the next
 * meeting or three days after the last one. This follows the playbook's preferred
 * reading, three days before the next meeting (setting `nurture_proof_days_before`).
 *
 * The playbook asks for one message a day at most, so steps 2 and 3 are offered only
 * on a day with no reminder (step 4 or 5) and no other nurture message already sent.
 */
function nurtureSteps({ appointment: a, messages, settings: s, zone, now }: AppointmentInput): SequenceStatus {
  const sched = ms(a.scheduled_at);
  if (now.getTime() >= sched) return finish('nurture', false, [], PAST);
  const mine = messages.filter((m) => m.appointment_id === a.id && sequenceOf(m.template_key) === 'nurture');
  const sent = (n: number) => mine.some((m) => m.template_key === nurtureKey(n));
  const sentToday = mine.some((m) => dayDiff(new Date(ms(m.sent_at)), now, zone) === 0);
  const daysUntil = dayDiff(now, new Date(sched), zone);
  const bookedToday = dayDiff(new Date(ms(a.booked_at)), now, zone) === 0;
  const due: DueStep[] = [];
  let note: string | null = null;

  if (!sent(1) && !mine.some((m) => m.template_key !== nurtureKey(1)) && (bookedToday || daysUntil >= 2)) {
    due.push(step(nurtureKey(1), 'nurture', 'Nurture 1: after the call', 'Straight after the call'));
  }
  if (daysUntil === 1 && !sent(4)) due.push(step(nurtureKey(4), 'nurture', 'Nurture 4: night before', 'The next meeting is tomorrow'));
  if (daysUntil === 0 && !bookedToday && !sent(5)) due.push(step(nurtureKey(5), 'nurture', 'Nurture 5: morning of the meeting', 'The next meeting is today'));
  if (daysUntil >= 2 && sent(1)) {
    if (sentToday) {
      note = 'One message a day at most: the next nurture step follows tomorrow';
    } else if (!sent(2)) {
      due.push(step(nurtureKey(2), 'nurture', 'Nurture 2: proof matched to the objection', 'Next after the first message'));
    } else if (!sent(3)) {
      if (daysUntil <= s.nurtureProofDaysBefore) {
        due.push(step(nurtureKey(3), 'nurture', 'Nurture 3: someone like them getting the result', `${s.nurtureProofDaysBefore} days out from the next meeting`));
      } else {
        note = `Nurture 3 is due ${s.nurtureProofDaysBefore} days before the next meeting`;
      }
    }
  }
  if (due.length === 0 && note === null) note = 'Nothing beyond the five steps; reminders follow the night before and on the day';
  return finish('nurture', false, due, note);
}

/**
 * The no-show cadence: one call attempt and one text on the day, then each day for
 * `noShowDailyDays`; a lighter period up to `noShowDirectDays` for which the source gives
 * no figure (`noShowWeek2Contacts`, empty by default); then the re-engagement sequence.
 */
function noShowSteps({ appointment: a, messages, settings: s, zone, now }: AppointmentInput): SequenceStatus {
  const sched = new Date(ms(a.scheduled_at));
  const day = Math.max(0, dayDiff(sched, now, zone));
  const mine = messages.filter((m) => m.appointment_id === a.id && sequenceOf(m.template_key) === 'no_show');
  const sent = (key: string) => mine.some((m) => m.template_key === key);
  const flags = { callFirst: true };

  if (day <= s.noShowDailyDays) {
    const key = noShowKey(day);
    if (sent(key)) return finish('no_show', false, [], day < s.noShowDailyDays ? 'Today\'s no-show message is sent; the next follows tomorrow' : 'Today\'s no-show message is sent');
    const label = day === 0 ? 'No-show message: day of the missed call' : `No-show message: day ${day} of ${s.noShowDailyDays}`;
    const when = day === 0 ? 'The slot has passed: one call attempt and one text' : 'One call attempt and one text each day';
    return finish('no_show', false, [step(key, 'no_show', label, when, flags)], null);
  }
  if (day <= s.noShowDirectDays) {
    const allowed = s.noShowWeek2Contacts;
    if (allowed === null) {
      return finish('no_show', false, [], 'Lighter contact until re-engagement starts; the source gives no figure, so set your own in settings');
    }
    const done = mine.filter((m) => /^noshow_w2_/.test(m.template_key));
    if (done.length >= allowed) return finish('no_show', false, [], 'The lighter contacts for this period are done; re-engagement follows');
    if (done.some((m) => dayDiff(new Date(ms(m.sent_at)), now, zone) === 0)) {
      return finish('no_show', false, [], 'Today\'s no-show message is sent');
    }
    const n = done.length + 1;
    return finish('no_show', false, [step(noShowWeek2Key(n), 'no_show', `No-show message: lighter contact ${n} of ${allowed}`, 'One call attempt and one text', flags)], null);
  }
  // After the direct requests: the same four steps as the pipeline group.
  return reengagementSteps({ lastCallAt: sched, messages, settings: s, zone, now, started: true });
}

/**
 * The four-step re-engagement sequence for the pipeline group: value, check-in, bump,
 * re-offer. It starts once more than `reengageAfterDays` have passed since the last call
 * (the source says "more than two weeks"). One step at a time, in order, each after a
 * double dial. The source gives no interval between steps: with `reengageIntervalDays`
 * empty the next step is offered as soon as the previous one is marked sent.
 *
 * Only messages sent since `lastCallAt` count, so a buyer who comes back into the
 * pipeline after another call starts the sequence again.
 */
export function reengagementSteps(input: {
  lastCallAt: Date | string;
  messages: readonly SeqMessage[];
  settings: SequenceSettings;
  zone: string;
  now: Date;
  /** True for no-shows past their two weeks of direct requests: the waiting period does not apply again. */
  started?: boolean;
}): SequenceStatus {
  const { messages, settings: s, zone, now } = input;
  const last = new Date(ms(input.lastCallAt));
  const days = dayDiff(last, now, zone);
  if (!input.started && days <= s.reengageAfterDays) {
    return finish('reengagement', false, [], `Re-engagement starts once more than ${s.reengageAfterDays} days have passed since the last call (day ${Math.max(0, days)} now)`);
  }
  const mine = messages.filter((m) => sequenceOf(m.template_key) === 'reengagement' && ms(m.sent_at) >= last.getTime());
  const find = (n: number) => mine.find((m) => m.template_key === reengageKey(n));
  let next = 1;
  while (next <= REENGAGE_STEPS && find(next)) next += 1;
  if (next > REENGAGE_STEPS) return finish('reengagement', false, [], 'All four re-engagement steps are sent');
  if (next > 1 && s.reengageIntervalDays !== null) {
    const previous = find(next - 1) as SeqMessage;
    const waited = dayDiff(new Date(ms(previous.sent_at)), now, zone);
    if (waited < s.reengageIntervalDays) {
      const left = s.reengageIntervalDays - waited;
      return finish('reengagement', false, [], `Re-engagement step ${next} is due in ${left} ${left === 1 ? 'day' : 'days'}`);
    }
  }
  const names = ['value', 'check-in', 'bump', 're-offer'];
  const when = next === 1 ? `More than ${s.reengageAfterDays} days since the last call` : 'The previous step is marked sent';
  return finish('reengagement', false, [step(reengageKey(next), 'reengagement', `Re-engagement ${next}: ${names[next - 1]}`, when, { callFirst: true })], null);
}

export type SeqLeadAppointment = SeqAppointment & { held_at?: Date | string | null };

/**
 * What is due for a lead as a whole, and for which appointment:
 *  - a scheduled appointment (the soonest): its confirmation timeline or nurture;
 *  - a pipeline lead whose latest call was missed: the no-show cadence;
 *  - any other pipeline lead: the re-engagement sequence, counted from the last call;
 *  - otherwise nothing.
 */
export function leadSteps(input: {
  lead: { status: string; do_not_contact: boolean; created_at: Date | string };
  appointments: readonly SeqLeadAppointment[];
  messages: readonly SeqMessage[];
  attempts?: readonly SeqAttempt[];
  /** The latest contact attempt, used as the last call when no appointment was held or missed. */
  lastContactAt?: Date | string | null;
  settings: SequenceSettings;
  zone: string;
  now: Date;
}): { status: SequenceStatus; appointment: SeqLeadAppointment | null } {
  const { lead, appointments, messages, attempts, settings, zone, now } = input;
  const none = { status: finish(null, false, [], null), appointment: null };
  if (lead.do_not_contact || lead.status === 'opted_out') return none;

  const scheduled = appointments.filter((a) => a.status === 'scheduled').sort((a, b) => ms(a.scheduled_at) - ms(b.scheduled_at))[0];
  if (scheduled) return { status: appointmentSteps({ appointment: scheduled, messages, attempts, settings, zone, now }), appointment: scheduled };
  if (lead.status !== 'pipeline') return none;

  const callTime = (a: SeqLeadAppointment) => ms(a.held_at ?? a.scheduled_at);
  const latest = appointments.filter((a) => a.status === 'held' || a.status === 'no_show').sort((a, b) => callTime(b) - callTime(a))[0];
  if (latest && latest.status === 'no_show') {
    return { status: appointmentSteps({ appointment: latest, messages, attempts, settings, zone, now }), appointment: latest };
  }
  const lastCallAt = latest ? new Date(callTime(latest)) : (input.lastContactAt ?? lead.created_at);
  return { status: reengagementSteps({ lastCallAt, messages, settings, zone, now }), appointment: latest ?? null };
}
