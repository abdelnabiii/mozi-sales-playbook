import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SeqAppointment, SeqAttempt, SeqMessage, SequenceStatus } from './sequences.ts';
import { appointmentSteps, CLOSER_REPLY_KEY, CONFIRM, isSequenceKey, leadSteps, MORNING_PROOF_KEY, noShowKey, noShowWeek2Key, nurtureKey, reengageKey, reengagementSteps, sequenceOf } from './sequences.ts';
import type { SequenceSettings } from './settings.ts';
import { parseSequenceSettings } from './settings.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const S: SequenceSettings = parseSequenceSettings({});
const at = (iso: string) => new Date(iso);
const keys = (status: SequenceStatus) => status.due.map((step) => step.key);

const BOOKED = at('2026-06-10T09:00:00Z');
const CALL = at('2026-06-12T15:00:00Z'); // 54 hours after booking
function appointment(over: Partial<SeqAppointment> = {}): SeqAppointment {
  return { id: 1, kind: 'first', booked_by: 'buyer', status: 'scheduled', scheduled_at: CALL, booked_at: BOOKED, confirmed_at: null, ...over };
}
const sent = (key: string, when: Date = BOOKED, appointmentId: number | null = 1): SeqMessage => ({ template_key: key, appointment_id: appointmentId, sent_at: when });
const noAnswer: SeqAttempt[] = [{ channel: 'call', outcome: 'no_answer', at: new Date(BOOKED.getTime() + 5 * 60 * 1000) }];
function run(now: Date, messages: SeqMessage[] = [], a: SeqAppointment = appointment(), attempts: SeqAttempt[] = noAnswer, settings = S) {
  return appointmentSteps({ appointment: a, messages, attempts, settings, zone: 'UTC', now });
}

test('the defaults are the source figures, with no figure for the two the source leaves open', () => {
  assert.deepEqual(S, {
    noReplyHours: 12,
    requestHoursBefore: 24,
    cancelHoursBefore: 12,
    reminderHoursBefore: 1,
    noShowDailyDays: 7,
    noShowDirectDays: 14,
    noShowWeek2Contacts: null,
    nurtureProofDaysBefore: 3,
    reengageAfterDays: 14,
    reengageIntervalDays: null,
  });
});

test('sequence keys are recognised and nothing else is', () => {
  for (const key of [...Object.values(CONFIRM), CLOSER_REPLY_KEY, MORNING_PROOF_KEY, nurtureKey(5), noShowKey(0), noShowKey(7), noShowWeek2Key(2), reengageKey(4)]) {
    assert.ok(isSequenceKey(key), key);
  }
  for (const key of ['opt_in_text', 'day1_text', 'setter_handover', 'nurture_6', 'reengage_5', 'confirm_t11']) assert.equal(isSequenceKey(key), false, key);
  assert.equal(sequenceOf('noshow_w2_1'), 'no_show');
});

// ---------- confirmation ----------

test('a new buyer booking that has not been rung yet: call now, no text', () => {
  const status = run(new Date(BOOKED.getTime() + 60 * 1000), [], appointment(), []);
  assert.equal(status.callNow, true);
  assert.deepEqual(keys(status), []);
  assert.equal(status.summary, 'Call now');
});

test('after an unanswered double dial: T1, then T2 to T4 together, then wait', () => {
  const now = new Date(BOOKED.getTime() + 10 * 60 * 1000);
  assert.deepEqual(keys(run(now)), [CONFIRM.T1]);
  assert.deepEqual(keys(run(now, [sent(CONFIRM.T1)])), [CONFIRM.T2_T4]);
  const waiting = run(now, [sent(CONFIRM.T1), sent(CONFIRM.T2_T4)]);
  assert.deepEqual(keys(waiting), []);
  assert.match(waiting.summary, /Waiting for a reply/);
});

test('an answered call offers no chasing text', () => {
  const status = run(new Date(BOOKED.getTime() + HOUR), [], appointment(), [{ channel: 'call', outcome: 'connected', at: new Date(BOOKED.getTime() + 60 * 1000) }]);
  assert.deepEqual(keys(status), []);
  assert.match(status.note ?? '', /mark the appointment confirmed/);
});

test('T5 is due 12 hours after booking with no reply, and not before', () => {
  const chased = [sent(CONFIRM.T1), sent(CONFIRM.T2_T4)];
  assert.deepEqual(keys(run(new Date(BOOKED.getTime() + 11 * HOUR), chased)), []);
  assert.deepEqual(keys(run(new Date(BOOKED.getTime() + 12 * HOUR), chased)), [CONFIRM.T5]);
  assert.deepEqual(keys(run(new Date(BOOKED.getTime() + 13 * HOUR), [...chased, sent(CONFIRM.T5)])), []);
});

test('T6 is due 24 hours before the call while unconfirmed, with the night-before text alongside', () => {
  const before = new Date(CALL.getTime() - 25 * HOUR);
  assert.ok(!keys(run(before, [sent(CONFIRM.T1), sent(CONFIRM.T2_T4), sent(CONFIRM.T5)])).includes(CONFIRM.T6));
  const status = run(new Date(CALL.getTime() - 24 * HOUR), [sent(CONFIRM.T1), sent(CONFIRM.T2_T4)]);
  assert.deepEqual(keys(status), [CONFIRM.T6, CONFIRM.T8]);
});

test('T7 is due 12 hours before the call with no reply, and goes with cancelling the slot', () => {
  const status = run(new Date(CALL.getTime() - 12 * HOUR), [sent(CONFIRM.T1), sent(CONFIRM.T6)]);
  assert.deepEqual(keys(status), [CONFIRM.T7]);
  assert.equal(status.due[0].cancelSlot, true);
  const after = run(new Date(CALL.getTime() - 11 * HOUR), [sent(CONFIRM.T7)]);
  assert.deepEqual(keys(after), []);
  assert.match(after.note ?? '', /mark the appointment cancelled/);
});

test('once confirmed the chasing steps are skipped; night before, morning and one hour before still go', () => {
  const confirmed = appointment({ confirmed_at: new Date(BOOKED.getTime() + HOUR) });
  assert.deepEqual(keys(run(new Date(BOOKED.getTime() + 13 * HOUR), [], confirmed)), []);
  assert.deepEqual(keys(run(new Date(CALL.getTime() - 20 * HOUR), [], confirmed)), [CONFIRM.T8]);
  assert.deepEqual(keys(run(at('2026-06-12T08:00:00Z'), [sent(CONFIRM.T8)], confirmed)), [CONFIRM.T9]);
  assert.deepEqual(keys(run(new Date(CALL.getTime() - 3 * HOUR), [sent(CONFIRM.T8), sent(CONFIRM.T9)], confirmed)), []);
  assert.deepEqual(keys(run(new Date(CALL.getTime() - HOUR), [sent(CONFIRM.T8), sent(CONFIRM.T9)], confirmed)), [CONFIRM.T10]);
  assert.deepEqual(keys(run(new Date(CALL.getTime() - 30 * 60 * 1000), [sent(CONFIRM.T10)], confirmed)), []);
});

test('the timings come from settings', () => {
  const custom = { ...S, noReplyHours: 6, requestHoursBefore: 30, cancelHoursBefore: 4, reminderHoursBefore: 2 };
  const chased = [sent(CONFIRM.T1), sent(CONFIRM.T2_T4)];
  assert.deepEqual(keys(run(new Date(BOOKED.getTime() + 6 * HOUR), chased, appointment(), noAnswer, custom)), [CONFIRM.T5]);
  assert.deepEqual(keys(run(new Date(CALL.getTime() - 30 * HOUR), chased, appointment(), noAnswer, custom)), [CONFIRM.T6, CONFIRM.T8]);
  assert.ok(!keys(run(new Date(CALL.getTime() - 6 * HOUR), [sent(CONFIRM.T6), sent(CONFIRM.T9)], appointment(), noAnswer, custom)).includes(CONFIRM.T7));
  assert.deepEqual(keys(run(new Date(CALL.getTime() - 4 * HOUR), [sent(CONFIRM.T6), sent(CONFIRM.T9)], appointment(), noAnswer, custom)), [CONFIRM.T7]);
  const confirmed = appointment({ confirmed_at: BOOKED });
  assert.deepEqual(keys(run(new Date(CALL.getTime() - 2 * HOUR), [sent(CONFIRM.T9)], confirmed, noAnswer, custom)), [CONFIRM.T10]);
});

test('booked for the same day: timed steps whose moment had passed at booking are dropped', () => {
  const sameDay = appointment({ booked_at: at('2026-06-12T09:00:00Z'), scheduled_at: at('2026-06-12T15:00:00Z') });
  const attempts: SeqAttempt[] = [{ channel: 'call', outcome: 'no_answer', at: at('2026-06-12T09:05:00Z') }];
  assert.deepEqual(keys(run(at('2026-06-12T09:10:00Z'), [], sameDay, attempts)), [CONFIRM.T1]);
  const later = run(at('2026-06-12T12:00:00Z'), [sent(CONFIRM.T1), sent(CONFIRM.T2_T4)], sameDay, attempts);
  assert.deepEqual(keys(later), [], 'no T6, no T7 and no morning text for a booking made that morning');
  assert.deepEqual(keys(run(at('2026-06-12T14:10:00Z'), [sent(CONFIRM.T1), sent(CONFIRM.T2_T4)], sameDay, attempts)), [CONFIRM.T10]);
});

test('setter-booked: reply in the handover thread, proof on the morning, T6 and T7 if unconfirmed', () => {
  const a = appointment({ booked_by: 'setter' });
  const first = run(new Date(BOOKED.getTime() + 60 * 1000), [], a, []);
  assert.equal(first.callNow, false);
  assert.deepEqual(keys(first), [CLOSER_REPLY_KEY]);
  assert.deepEqual(keys(run(new Date(BOOKED.getTime() + 13 * HOUR), [sent(CLOSER_REPLY_KEY)], a, [])), [], 'no T1 to T5 for a setter-booked appointment');
  assert.deepEqual(keys(run(new Date(CALL.getTime() - 24 * HOUR), [sent(CLOSER_REPLY_KEY)], a, [])), [CONFIRM.T6, CONFIRM.T8]);
  const confirmed = { ...a, confirmed_at: BOOKED };
  assert.deepEqual(keys(run(at('2026-06-12T08:00:00Z'), [sent(CLOSER_REPLY_KEY), sent(CONFIRM.T8)], confirmed, [])), [MORNING_PROOF_KEY]);
});

test('messages marked for another appointment do not count', () => {
  const now = new Date(BOOKED.getTime() + 10 * 60 * 1000);
  assert.deepEqual(keys(run(now, [sent(CONFIRM.T1, BOOKED, 99)])), [CONFIRM.T1]);
});

test('once the call time has passed the row asks for held or no-show', () => {
  const status = run(new Date(CALL.getTime() + 60 * 1000));
  assert.deepEqual(keys(status), []);
  assert.match(status.summary, /held or no-show/);
});

test('held and cancelled appointments have nothing due', () => {
  for (const status of ['held', 'cancelled']) {
    const result = run(new Date(CALL.getTime() + DAY), [], appointment({ status }));
    assert.equal(result.sequence, null);
    assert.deepEqual(keys(result), []);
  }
});

// ---------- no-show ----------

const missed = appointment({ status: 'no_show', confirmed_at: BOOKED });
const afterCall = (days: number, hours = 1) => new Date(CALL.getTime() + days * DAY + hours * HOUR);

test('no-show: a message on the day, then one each day of week 1', () => {
  const day0 = run(afterCall(0), [], missed);
  assert.deepEqual(keys(day0), [noShowKey(0)]);
  assert.equal(day0.due[0].callFirst, true);
  assert.deepEqual(keys(run(afterCall(0, 2), [sent(noShowKey(0), afterCall(0))], missed)), []);
  assert.deepEqual(keys(run(afterCall(1), [sent(noShowKey(0), afterCall(0))], missed)), [noShowKey(1)]);
  assert.deepEqual(keys(run(afterCall(7), [], missed)), [noShowKey(7)], 'a missed day is not caught up; only today is offered');
  assert.deepEqual(keys(run(afterCall(7, 2), [sent(noShowKey(7), afterCall(7))], missed)), []);
});

test('no-show week 2 is lighter with no figure: nothing is offered until a number is set', () => {
  const open = run(afterCall(9), [], missed);
  assert.deepEqual(keys(open), []);
  assert.match(open.note ?? '', /source gives no figure/);
  const two = { ...S, noShowWeek2Contacts: 2 };
  assert.deepEqual(keys(run(afterCall(9), [], missed, [], two)), [noShowWeek2Key(1)]);
  assert.deepEqual(keys(run(afterCall(9, 3), [sent(noShowWeek2Key(1), afterCall(9))], missed, [], two)), [], 'one a day at most');
  assert.deepEqual(keys(run(afterCall(11), [sent(noShowWeek2Key(1), afterCall(9))], missed, [], two)), [noShowWeek2Key(2)]);
  assert.deepEqual(keys(run(afterCall(13), [sent(noShowWeek2Key(1), afterCall(9)), sent(noShowWeek2Key(2), afterCall(11))], missed, [], two)), []);
});

test('no-show: after two weeks of direct requests the buyer moves to re-engagement', () => {
  assert.deepEqual(keys(run(afterCall(14), [], missed)), []);
  const moved = run(afterCall(15), [], missed);
  assert.equal(moved.sequence, 'reengagement');
  assert.deepEqual(keys(moved), [reengageKey(1)]);
});

// ---------- nurture ----------

const followUp = (bookedIso: string, callIso: string) => appointment({ id: 2, kind: 'follow_up', booked_by: 'closer', booked_at: at(bookedIso), scheduled_at: at(callIso), confirmed_at: null });
const n = (step: number, iso: string) => sent(nurtureKey(step), at(iso), 2);

test('nurture with four days between the calls: one step a day, five in all', () => {
  const a = followUp('2026-06-10T16:00:00Z', '2026-06-14T10:00:00Z');
  assert.deepEqual(keys(run(at('2026-06-10T16:05:00Z'), [], a)), [nurtureKey(1)]);
  const one = n(1, '2026-06-10T16:06:00Z');
  const sameDay = run(at('2026-06-10T18:00:00Z'), [one], a);
  assert.deepEqual(keys(sameDay), []);
  assert.match(sameDay.note ?? '', /One message a day/);
  assert.deepEqual(keys(run(at('2026-06-11T09:00:00Z'), [one], a)), [nurtureKey(2)]);
  const two = n(2, '2026-06-11T09:05:00Z');
  assert.deepEqual(keys(run(at('2026-06-12T09:00:00Z'), [one, two], a)), [nurtureKey(3)]);
  const three = n(3, '2026-06-12T09:05:00Z');
  assert.deepEqual(keys(run(at('2026-06-13T18:00:00Z'), [one, two, three], a)), [nurtureKey(4)]);
  assert.deepEqual(keys(run(at('2026-06-14T08:00:00Z'), [one, two, three, n(4, '2026-06-13T18:05:00Z')], a)), [nurtureKey(5)]);
  const done = run(at('2026-06-14T08:30:00Z'), [one, two, three, n(4, '2026-06-13T18:05:00Z'), n(5, '2026-06-14T08:05:00Z')], a);
  assert.deepEqual(keys(done), []);
});

test('nurture step 3 waits until three days before the next meeting (the reading the playbook prefers)', () => {
  const a = followUp('2026-06-10T16:00:00Z', '2026-06-20T10:00:00Z');
  const messages = [n(1, '2026-06-10T16:06:00Z'), n(2, '2026-06-11T09:00:00Z')];
  const early = run(at('2026-06-13T09:00:00Z'), messages, a);
  assert.deepEqual(keys(early), [], 'three days after the last call is not the trigger');
  assert.match(early.note ?? '', /3 days before the next meeting/);
  assert.deepEqual(keys(run(at('2026-06-17T09:00:00Z'), messages, a)), [nurtureKey(3)]);
  assert.deepEqual(keys(run(at('2026-06-15T09:00:00Z'), messages, a, [], { ...S, nurtureProofDaysBefore: 5 })), [nurtureKey(3)]);
});

test('nurture with the next meeting tomorrow: after the call, the night before and the morning only', () => {
  const a = followUp('2026-06-10T10:00:00Z', '2026-06-11T10:00:00Z');
  assert.deepEqual(keys(run(at('2026-06-10T10:05:00Z'), [], a)), [nurtureKey(1), nurtureKey(4)]);
  assert.deepEqual(keys(run(at('2026-06-11T08:00:00Z'), [n(1, '2026-06-10T10:06:00Z'), n(4, '2026-06-10T19:00:00Z')], a)), [nurtureKey(5)]);
});

// ---------- re-engagement ----------

const LAST_CALL = at('2026-06-01T12:00:00Z');
const re = (now: string, messages: SeqMessage[] = [], settings = S) => reengagementSteps({ lastCallAt: LAST_CALL, messages, settings, zone: 'UTC', now: at(now) });
const r = (step: number, iso: string) => sent(reengageKey(step), at(iso), null);

test('re-engagement starts only once more than 14 days have passed since the last call', () => {
  const waiting = re('2026-06-15T12:00:00Z');
  assert.deepEqual(keys(waiting), []);
  assert.match(waiting.note ?? '', /more than 14 days/);
  const due = re('2026-06-16T09:00:00Z');
  assert.deepEqual(keys(due), [reengageKey(1)]);
  assert.equal(due.due[0].callFirst, true);
  assert.deepEqual(keys(re('2026-06-09T09:00:00Z', [], { ...S, reengageAfterDays: 7 })), [reengageKey(1)]);
});

test('with no interval set, each step is offered as soon as the previous one is marked sent', () => {
  assert.deepEqual(keys(re('2026-06-16T09:00:00Z', [r(1, '2026-06-16T08:00:00Z')])), [reengageKey(2)]);
  assert.deepEqual(keys(re('2026-06-16T09:00:00Z', [r(1, '2026-06-16T08:00:00Z'), r(2, '2026-06-16T08:30:00Z'), r(3, '2026-06-16T08:40:00Z')])), [reengageKey(4)]);
  const done = re('2026-06-17T09:00:00Z', [1, 2, 3, 4].map((step) => r(step, '2026-06-16T08:00:00Z')));
  assert.deepEqual(keys(done), []);
  assert.match(done.note ?? '', /All four/);
});

test('with an interval set, the next step waits that many days', () => {
  const spaced = { ...S, reengageIntervalDays: 3 };
  const waiting = re('2026-06-18T09:00:00Z', [r(1, '2026-06-16T08:00:00Z')], spaced);
  assert.deepEqual(keys(waiting), []);
  assert.match(waiting.note ?? '', /step 2 is due in 1 day/);
  assert.deepEqual(keys(re('2026-06-19T09:00:00Z', [r(1, '2026-06-16T08:00:00Z')], spaced)), [reengageKey(2)]);
});

test('steps sent before the last call belong to an earlier round and do not count', () => {
  assert.deepEqual(keys(re('2026-06-16T09:00:00Z', [r(1, '2026-05-01T08:00:00Z'), r(2, '2026-05-03T08:00:00Z')])), [reengageKey(1)]);
});

// ---------- a lead as a whole ----------

const baseLead = { status: 'pipeline', do_not_contact: false, created_at: at('2026-05-01T00:00:00Z') };
const forLead = (lead: typeof baseLead, appointments: (SeqAppointment & { held_at?: Date | null })[], now: string, messages: SeqMessage[] = []) =>
  leadSteps({ lead, appointments, messages, attempts: [], settings: S, zone: 'UTC', now: at(now) });

test('lead: a scheduled appointment wins; a pipeline lead gets the no-show cadence or re-engagement', () => {
  const heldLong = { ...appointment({ id: 5, status: 'held', scheduled_at: LAST_CALL }), held_at: LAST_CALL };
  const scheduled = forLead({ ...baseLead, status: 'set' }, [heldLong, followUp('2026-06-10T16:00:00Z', '2026-06-14T10:00:00Z')], '2026-06-10T16:05:00Z');
  assert.equal(scheduled.appointment?.id, 2);
  assert.deepEqual(keys(scheduled.status), [nurtureKey(1)]);

  const pipeline = forLead(baseLead, [heldLong], '2026-06-16T09:00:00Z');
  assert.deepEqual(keys(pipeline.status), [reengageKey(1)]);

  const noShow = forLead(baseLead, [heldLong, { ...missed, id: 6 }], '2026-06-13T09:00:00Z');
  assert.equal(noShow.appointment?.id, 6);
  assert.deepEqual(keys(noShow.status), [noShowKey(1)]);
});

test('lead: opted out, or not in the pipeline with no meeting booked, has nothing due', () => {
  const heldLong = appointment({ id: 5, status: 'held', scheduled_at: LAST_CALL });
  assert.equal(forLead({ ...baseLead, do_not_contact: true }, [heldLong], '2026-06-16T09:00:00Z').status.sequence, null);
  assert.equal(forLead({ ...baseLead, status: 'opted_out' }, [appointment()], '2026-06-10T10:00:00Z').status.sequence, null);
  assert.equal(forLead({ ...baseLead, status: 'won' }, [heldLong], '2026-06-16T09:00:00Z').status.sequence, null);
});
