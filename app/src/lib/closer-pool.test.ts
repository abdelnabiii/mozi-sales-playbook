import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PoolLead } from './closer-pool.ts';
import { CLOSER_POOL_IDLE_HOURS_APP_DEFAULT, inCloserPool, nextFromPool, parseCloserPool } from './closer-pool.ts';

const now = new Date('2026-03-10T12:00:00Z');
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
const lead = (over: Partial<PoolLead> = {}): PoolLead => ({
  id: 1, opted_in_at: ago(72), closer_id: null, setter_id: null, status: 'new', do_not_contact: false, is_test: false,
  updated_at: ago(72), appointments: 0, last_activity_at: null, ...over,
});

test('settings: on by default, and an empty idle time is the app default of 24 hours', () => {
  assert.deepEqual(parseCloserPool({}), { enabled: true, idleHours: 24, idleIsAppDefault: true });
  assert.equal(CLOSER_POOL_IDLE_HOURS_APP_DEFAULT, 24);
  assert.deepEqual(parseCloserPool({ closer_pool_enabled: 'false', closer_pool_idle_hours: '48' }), { enabled: false, idleHours: 48, idleIsAppDefault: false });
  assert.equal(parseCloserPool({ closer_pool_idle_hours: '0' }).idleIsAppDefault, true);
  assert.equal(parseCloserPool({ closer_pool_idle_hours: 'soon' }).idleHours, 24);
});

test('an opted-in lead nobody is working is in the pool', () => {
  assert.equal(inCloserPool(lead(), now, 24), true);
  assert.equal(inCloserPool(lead({ status: 'working', setter_id: 9, updated_at: ago(30), last_activity_at: ago(30) }), now, 24), true);
});

test('a lead that did not opt in, or already has a closer, is not', () => {
  assert.equal(inCloserPool(lead({ opted_in_at: null }), now, 24), false);
  assert.equal(inCloserPool(lead({ closer_id: 4 }), now, 24), false);
});

test('opted out, do not contact, a test lead, or a lead no longer open: never', () => {
  assert.equal(inCloserPool(lead({ status: 'opted_out', do_not_contact: true }), now, 24), false);
  assert.equal(inCloserPool(lead({ do_not_contact: true }), now, 24), false);
  assert.equal(inCloserPool(lead({ is_test: true }), now, 24), false);
  for (const status of ['set', 'won', 'lost', 'pipeline', 'unqualified', 'opted_out']) assert.equal(inCloserPool(lead({ status }), now, 24), false, status);
});

test('a lead that ever had an appointment is not, even a cancelled one', () => {
  assert.equal(inCloserPool(lead({ appointments: 1 }), now, 24), false);
});

test('a lead a setter worked in the last N hours is not; after N hours it is', () => {
  const worked = (hours: number) => lead({ status: 'working', setter_id: 9, updated_at: ago(hours), last_activity_at: ago(hours) });
  assert.equal(inCloserPool(worked(2), now, 24), false);
  assert.equal(inCloserPool(worked(23.9), now, 24), false);
  assert.equal(inCloserPool(worked(24.1), now, 24), true);
  // The setting changes the answer.
  assert.equal(inCloserPool(worked(30), now, 48), false);
  assert.equal(inCloserPool(worked(2), now, 1), true);
  // A message marked sent counts as work, whoever owns the lead.
  assert.equal(inCloserPool(lead({ last_activity_at: ago(1) }), now, 24), false);
});

test('a lead a setter has just taken, with nothing logged yet, is being worked', () => {
  assert.equal(inCloserPool(lead({ setter_id: 9, updated_at: ago(0.1) }), now, 24), false);
  // With no setter, a recent edit does not matter.
  assert.equal(inCloserPool(lead({ updated_at: ago(0.1) }), now, 24), true);
});

test('take next lead gives the newest opt-in in the pool', () => {
  const leads = [
    lead({ id: 1, opted_in_at: ago(90) }),
    lead({ id: 2, opted_in_at: ago(30) }),
    lead({ id: 3, opted_in_at: ago(5), is_test: true }),
    lead({ id: 4, opted_in_at: ago(3), closer_id: 8 }),
    lead({ id: 5, opted_in_at: ago(40) }),
  ];
  assert.equal(nextFromPool(leads, now, 24)?.id, 2);
  assert.equal(nextFromPool([], now, 24), null);
  assert.equal(nextFromPool([lead({ is_test: true })], now, 24), null);
});
