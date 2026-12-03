import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canCorrectCall, canReverseOptOut, deriveLeadStatus, planCorrection, recordedAt, stateProblem, statusAfterOptOutReversal } from './corrections.ts';

const HOUR = 3_600_000;
const now = new Date('2026-03-10T12:00:00Z');
const ago = (hours: number) => new Date(now.getTime() - hours * HOUR);
const closer = { id: 5, roles: ['closer'] };
const otherCloser = { id: 6, roles: ['closer'] };
const manager = { id: 2, roles: ['manager'] };
const otherManager = { id: 3, roles: ['manager'] };
const exec = { id: 1, roles: ['exec'] };
const setter = { id: 7, roles: ['setter'] };
const call = (hoursAgo: number, extra: object = {}) => ({ closer_id: 5, closer_manager_id: 2, status: 'held', scheduled_at: ago(hoursAgo + 1), held_at: ago(hoursAgo), status_at: ago(hoursAgo), ...extra });

test('the closer corrects their own call within 24 hours and not after', () => {
  assert.deepEqual(canCorrectCall(closer, call(1), now), { ok: true, role: 'closer' });
  assert.deepEqual(canCorrectCall(closer, call(24), now), { ok: true, role: 'closer' });
  const late = canCorrectCall(closer, call(24.5), now);
  assert.equal(late.ok, false);
  assert.match((late as { reason: string }).reason, /24 hours/);
});

test("the closer's manager and top management correct at any time", () => {
  assert.deepEqual(canCorrectCall(manager, call(500), now), { ok: true, role: 'leader' });
  assert.deepEqual(canCorrectCall(exec, call(5000), now), { ok: true, role: 'leader' });
});

test('nobody else corrects: another closer, another manager, the setter, a signed-out visitor', () => {
  for (const user of [otherCloser, otherManager, setter, null]) assert.equal(canCorrectCall(user, call(1), now).ok, false);
});

test('a manager who took the call themselves is held to the 24 hours', () => {
  const own = { closer_id: 2, closer_manager_id: null, status: 'held', scheduled_at: ago(40), held_at: ago(40), status_at: ago(40) };
  assert.equal(canCorrectCall(manager, own, now).ok, false);
  assert.equal(canCorrectCall(manager, { ...own, held_at: ago(2), status_at: ago(2) }, now).ok, true);
});

test('a call still scheduled has nothing to correct', () => {
  assert.equal(canCorrectCall(exec, call(1, { status: 'scheduled' }), now).ok, false);
});

test('the 24 hours count from the first recording, and old calls fall back to the call time', () => {
  assert.equal(recordedAt(call(3)).getTime(), ago(3).getTime());
  // Recorded before status_at existed: a no-show has only its scheduled time.
  const legacy = { closer_id: 5, status: 'no_show', scheduled_at: ago(30), held_at: null, outcome_at: null, status_at: null };
  assert.equal(recordedAt(legacy).getTime(), ago(30).getTime());
  assert.equal(canCorrectCall(closer, legacy, now).ok, false);
  // A correction does not restart the clock: status_at is kept, whatever outcome_at says.
  assert.equal(recordedAt({ ...call(30), outcome_at: ago(1) }).getTime(), ago(30).getTime());
});

test('only a manager or top management reverses an opt-out', () => {
  assert.equal(canReverseOptOut(manager), true);
  assert.equal(canReverseOptOut(exec), true);
  assert.equal(canReverseOptOut(closer), false);
  assert.equal(canReverseOptOut(setter), false);
  assert.equal(canReverseOptOut(null), false);
});

test('an outcome belongs to a held call only', () => {
  assert.equal(stateProblem({ status: 'held', outcome: 'closed' }), null);
  assert.equal(stateProblem({ status: 'held', outcome: null }), null);
  assert.equal(stateProblem({ status: 'no_show', outcome: null }), null);
  assert.notEqual(stateProblem({ status: 'no_show', outcome: 'closed' }), null);
  assert.notEqual(stateProblem({ status: 'scheduled', outcome: 'pipeline' }), null);
});

test('changing away from closed removes the sale; changing to closed creates it', () => {
  const away = planCorrection({ status: 'held', outcome: 'closed' }, { status: 'held', outcome: 'pipeline' });
  assert.equal(away.removeSale, true);
  assert.equal(away.createSale, false);
  const to = planCorrection({ status: 'held', outcome: 'pipeline' }, { status: 'held', outcome: 'closed' });
  assert.equal(to.createSale, true);
  assert.equal(to.removeSale, false);
  // A closed call that turns out to be a no-show loses its sale too.
  assert.equal(planCorrection({ status: 'held', outcome: 'closed' }, { status: 'no_show', outcome: null }).removeSale, true);
});

test('changing away from next meeting cancels the follow-up; changing to it books one', () => {
  assert.equal(planCorrection({ status: 'held', outcome: 'next_meeting' }, { status: 'held', outcome: 'pipeline' }).cancelFollowUp, true);
  assert.equal(planCorrection({ status: 'held', outcome: 'next_meeting' }, { status: 'cancelled', outcome: null }).cancelFollowUp, true);
  const to = planCorrection({ status: 'held', outcome: null }, { status: 'held', outcome: 'next_meeting' });
  assert.equal(to.bookFollowUp, true);
  assert.equal(to.cancelFollowUp, false);
});

test('changing to or from opted out applies or reverses the opt-out', () => {
  assert.equal(planCorrection({ status: 'held', outcome: 'pipeline' }, { status: 'held', outcome: 'opted_out' }).applyOptOut, true);
  const from = planCorrection({ status: 'held', outcome: 'opted_out' }, { status: 'held', outcome: 'closed' });
  assert.equal(from.reverseOptOut, true);
  assert.equal(from.createSale, true);
  assert.equal(from.applyOptOut, false);
});

test('the same state is no change, and touches nothing', () => {
  const plan = planCorrection({ status: 'held', outcome: 'closed' }, { status: 'held', outcome: 'closed' });
  assert.deepEqual(plan, { changed: false, removeSale: false, createSale: false, cancelFollowUp: false, bookFollowUp: false, applyOptOut: false, reverseOptOut: false });
});

test('the lead status is worked out from the records left after the correction', () => {
  const at = (h: number) => ago(h);
  assert.equal(deriveLeadStatus({ optedOut: true, hasSale: true, calls: [] }), 'opted_out');
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: true, calls: [{ status: 'held', outcome: 'closed', at: at(2) }] }), 'won');
  // The sale was removed: a closed call corrected to pipeline leaves a pipeline lead.
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'held', outcome: 'pipeline', at: at(2) }] }), 'pipeline');
  // Held, outcome withdrawn: the lead is set again until the outcome is recorded.
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'held', outcome: null, at: at(2) }] }), 'set');
  // A follow-up still in the calendar keeps the lead set, whatever the earlier call says.
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'held', outcome: 'next_meeting', at: at(50) }, { status: 'scheduled', outcome: null, at: at(-20) }] }), 'set');
  // Next meeting whose follow-up was cancelled: nothing booked, so pipeline.
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'held', outcome: 'next_meeting', at: at(50) }, { status: 'cancelled', outcome: null, at: at(-20) }] }), 'pipeline');
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'no_show', outcome: null, at: at(3) }] }), 'pipeline');
  // The latest call decides, not the one corrected.
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'held', outcome: null, at: at(100) }, { status: 'held', outcome: 'pipeline', at: at(3) }] }), 'pipeline');
  // A cancelled call is passed over, even a later one: the held call with no outcome still decides.
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'held', outcome: null, at: at(30) }, { status: 'cancelled', outcome: null, at: at(-48) }] }), 'set');
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [{ status: 'cancelled', outcome: null, at: at(5) }] }), 'pipeline');
  assert.equal(deriveLeadStatus({ optedOut: false, hasSale: false, calls: [] }), 'working');
});

test('reversing an opt-out restores the stored status; cancelled appointments stay cancelled', () => {
  assert.equal(statusAfterOptOutReversal('working', { scheduled: false, anyAppointment: false }), 'working');
  assert.equal(statusAfterOptOutReversal('new', { scheduled: false, anyAppointment: false }), 'new');
  assert.equal(statusAfterOptOutReversal('won', { scheduled: false, anyAppointment: true }), 'won');
  // Was set, and the opt-out cancelled the call: nothing is booked, so the lead is pipeline.
  assert.equal(statusAfterOptOutReversal('set', { scheduled: false, anyAppointment: true }), 'pipeline');
  assert.equal(statusAfterOptOutReversal('set', { scheduled: true, anyAppointment: true }), 'set');
  // Opted out before the status was stored.
  assert.equal(statusAfterOptOutReversal(null, { scheduled: false, anyAppointment: false }), 'working');
  assert.equal(statusAfterOptOutReversal(null, { scheduled: false, anyAppointment: true }), 'pipeline');
  assert.equal(statusAfterOptOutReversal('opted_out', { scheduled: false, anyAppointment: false }), 'working');
});
