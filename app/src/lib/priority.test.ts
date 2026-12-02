import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PriorityAppointment, PriorityLead } from './priority.ts';
import { buildPriorityList, PRIORITY_GROUPS } from './priority.ts';

const NOW = new Date('2026-06-15T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const inDays = (n: number) => new Date(NOW.getTime() + n * DAY);
const ME = 7;

let nextId = 100;
function lead(id: number, over: Partial<PriorityLead> = {}): PriorityLead {
  return { id, status: 'set', do_not_contact: false, closer_id: ME, setter_id: 3, opted_in_at: daysAgo(20), created_at: daysAgo(20), last_contact_at: daysAgo(1), ...over };
}
function appt(leadId: number, over: Partial<PriorityAppointment> = {}): PriorityAppointment {
  nextId += 1;
  return { id: nextId, lead_id: leadId, closer_id: ME, kind: 'first', booked_by: 'setter', status: 'scheduled', scheduled_at: inDays(1), held_at: null, ...over };
}
function build(leads: PriorityLead[], appointments: PriorityAppointment[], asked: number[] = [], closerId = ME) {
  return buildPriorityList({ closerId, leads, appointments, referralAskedLeadIds: asked, pipelineDays: 60, reengageAfterDays: 14, zone: 'UTC', now: NOW });
}
const ids = (entries: { lead: { id: number } }[]) => entries.map((entry) => entry.lead.id);

test('the groups come in the playbook order', () => {
  assert.deepEqual([...PRIORITY_GROUPS], ['p1_buyer', 'p1_setter', 'p2', 'p3', 'block_referrals', 'block_unbooked']);
});

test('priority 1 splits buyer-booked from setter-booked appointments not yet spoken to, soonest first', () => {
  const list = build(
    [lead(1), lead(2), lead(3), lead(4)],
    [
      appt(1, { booked_by: 'buyer', scheduled_at: inDays(2) }),
      appt(2, { booked_by: 'buyer', scheduled_at: inDays(1) }),
      appt(3, { booked_by: 'setter' }),
      appt(4, { booked_by: 'closer' }),
    ],
  );
  assert.deepEqual(ids(list.p1_buyer), [2, 1]);
  assert.deepEqual(ids(list.p1_setter).sort(), [3, 4], 'a first meeting the closer booked themselves sits with the setter-booked ones');
  assert.equal(list.p2.length, 0);
});

test('a buyer who has held a call with this closer is priority 2, as is any follow-up', () => {
  const list = build(
    [lead(1), lead(2), lead(3)],
    [
      appt(1, { status: 'held', scheduled_at: daysAgo(2), held_at: daysAgo(2) }),
      appt(1, { kind: 'follow_up', booked_by: 'closer', scheduled_at: inDays(3) }),
      // Rebooked by the buyer after a held call: already spoken to, so not priority 1.
      appt(2, { status: 'held', scheduled_at: daysAgo(9), held_at: daysAgo(9) }),
      appt(2, { booked_by: 'buyer', scheduled_at: inDays(1) }),
      // Held with another closer: this closer has not spoken to them.
      appt(3, { status: 'held', closer_id: 99, scheduled_at: daysAgo(4), held_at: daysAgo(4) }),
      appt(3, { booked_by: 'buyer', scheduled_at: inDays(2) }),
    ],
  );
  assert.deepEqual(ids(list.p2), [2, 1]);
  assert.deepEqual(ids(list.p1_buyer), [3]);
});

test('appointments of other closers, and ones that are not scheduled, are not listed', () => {
  const list = build([lead(1), lead(2)], [appt(1, { closer_id: 99 }), appt(2, { status: 'cancelled' })]);
  for (const group of ['p1_buyer', 'p1_setter', 'p2'] as const) assert.equal(list[group].length, 0);
});

test('pipeline: last contact within the look-back, newest first', () => {
  const list = build(
    [
      lead(1, { status: 'pipeline', last_contact_at: daysAgo(30) }),
      lead(2, { status: 'pipeline', last_contact_at: daysAgo(3) }),
      lead(3, { status: 'pipeline', last_contact_at: daysAgo(61) }),
      lead(4, { status: 'pipeline', last_contact_at: daysAgo(60) }),
      lead(5, { status: 'pipeline', closer_id: 99 }),
    ],
    [],
  );
  assert.deepEqual(ids(list.p3), [2, 1, 4]);
});

test('pipeline: re-engagement only once more than 14 days have passed since the last call', () => {
  const list = build(
    [
      lead(1, { status: 'pipeline', last_contact_at: daysAgo(14) }),
      lead(2, { status: 'pipeline', last_contact_at: daysAgo(15) }),
      // A text yesterday does not move the last call, which was the held appointment 20 days ago.
      lead(3, { status: 'pipeline', last_contact_at: daysAgo(1) }),
    ],
    [appt(1, { status: 'held', scheduled_at: daysAgo(14), held_at: daysAgo(14) }), appt(2, { status: 'held', scheduled_at: daysAgo(15), held_at: daysAgo(15) }), appt(3, { status: 'held', scheduled_at: daysAgo(20), held_at: daysAgo(20) })],
  );
  const by = new Map(list.p3.map((entry) => [entry.lead.id, entry]));
  assert.equal(by.get(1)?.reengage, false, 'exactly two weeks is not "more than two weeks"');
  assert.equal(by.get(2)?.reengage, true);
  assert.equal(by.get(3)?.reengage, true);
  assert.equal(by.get(3)?.lastCallAt?.getTime(), daysAgo(20).getTime());
});

test('the re-engagement threshold is a setting', () => {
  const leads = [lead(1, { status: 'pipeline', last_contact_at: daysAgo(8) })];
  const at = (days: number) => buildPriorityList({ closerId: ME, leads, appointments: [], referralAskedLeadIds: [], pipelineDays: 60, reengageAfterDays: days, zone: 'UTC', now: NOW }).p3[0].reengage;
  assert.equal(at(14), false);
  assert.equal(at(7), true);
});

test('pipeline: a missed appointment is carried so the no-show cadence can be offered', () => {
  const missed = appt(1, { status: 'no_show', scheduled_at: daysAgo(1) });
  const list = build([lead(1, { status: 'pipeline' })], [missed]);
  assert.equal(list.p3[0].appointment?.id, missed.id);
  assert.equal(list.p3[0].reengage, false);
});

test('daily block, first: customers with no referral ask recorded', () => {
  const list = build([lead(1, { status: 'won' }), lead(2, { status: 'won' }), lead(3, { status: 'won', closer_id: 99 })], [], [2]);
  assert.deepEqual(ids(list.block_referrals), [1]);
});

test('daily block, second: opt-in leads, new or working, that never had an appointment, newest first', () => {
  const list = build(
    [
      lead(1, { status: 'working', opted_in_at: daysAgo(5) }),
      lead(2, { status: 'new', opted_in_at: daysAgo(2) }),
      lead(3, { status: 'working', opted_in_at: null }),
      lead(4, { status: 'working', opted_in_at: daysAgo(1) }),
      lead(5, { status: 'lost', opted_in_at: daysAgo(1) }),
      lead(6, { status: 'new', opted_in_at: daysAgo(1), closer_id: 99, setter_id: 98 }),
    ],
    [appt(4, { status: 'cancelled' })],
  );
  assert.deepEqual(ids(list.block_unbooked), [2, 1]);
});

test('opted-out leads are excluded from every group', () => {
  const out = { do_not_contact: true };
  const list = build(
    [
      lead(1, out),
      lead(2, { status: 'opted_out' }),
      lead(3, { ...out, status: 'pipeline' }),
      lead(4, { ...out, status: 'won' }),
      lead(5, { ...out, status: 'working' }),
      lead(6, { ...out }),
    ],
    [appt(1, { booked_by: 'buyer' }), appt(2), appt(6, { kind: 'follow_up' })],
  );
  for (const group of PRIORITY_GROUPS) assert.equal(list[group].length, 0, group);
});

test('a lead with a scheduled appointment appears once, in the appointment group only', () => {
  const list = build([lead(1, { status: 'pipeline' })], [appt(1, { booked_by: 'buyer' })]);
  assert.deepEqual(ids(list.p1_buyer), [1]);
  assert.equal(list.p3.length, 0);
});
