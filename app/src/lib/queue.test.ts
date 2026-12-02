import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSetterQueue } from './queue.ts';
import type { QueueAttempt } from './queue.ts';
import { parseCadence } from './settings.ts';

const cadence = parseCadence({});
const now = new Date('2026-12-04T15:00:00Z');
type L = { id: string; status: string; do_not_contact: boolean; opted_in_at: string | null; created_at: string };
const lead = (id: string, optedIn: string, over: Partial<L> = {}): L => ({
  id,
  status: 'working',
  do_not_contact: false,
  opted_in_at: optedIn,
  created_at: optedIn,
  ...over,
});
const call = (at: string, outcome = 'no_answer'): QueueAttempt => ({ channel: 'call', outcome, at });
const allMessages = ['opt_in_text', 'day1_email', 'day1_text', 'day3_email', 'day3_text'];
const item = (l: L, attempts: QueueAttempt[] = [], sentKeys: string[] = allMessages) => ({ lead: l, attempts, sentKeys });
const ids = (entries: { lead: L }[]) => entries.map((e) => e.lead.id);

test('due now: untouched leads first, then the earliest cadence day, oldest opt-in first', () => {
  const queue = buildSetterQueue(
    [
      item(lead('day3', '2026-12-02T10:00:00Z'), [call('2026-12-02T10:05:00Z'), call('2026-12-02T12:00:00Z'), call('2026-12-02T14:00:00Z'), call('2026-12-03T10:00:00Z'), call('2026-12-03T12:00:00Z')]),
      item(lead('day1-late', '2026-12-04T12:00:00Z'), [call('2026-12-04T12:05:00Z')]),
      item(lead('day1-early', '2026-12-04T09:00:00Z'), [call('2026-12-04T09:05:00Z')]),
      item(lead('new-late', '2026-12-04T14:00:00Z', { status: 'new' })),
      item(lead('new-early', '2026-12-04T13:00:00Z', { status: 'new' })),
      item(lead('day2', '2026-12-03T10:00:00Z'), [call('2026-12-03T10:05:00Z'), call('2026-12-03T11:00:00Z'), call('2026-12-03T12:00:00Z')]),
    ],
    cadence,
    'UTC',
    now,
  );
  assert.deepEqual(ids(queue.due), ['new-early', 'new-late', 'day1-early', 'day1-late', 'day2', 'day3']);
  assert.deepEqual(queue.overdue, []);
  assert.equal(queue.due[2].lastAttempt?.at, '2026-12-04T09:05:00Z');
  assert.equal(queue.due[0].lastAttempt, null);
});

test('overdue leads are listed separately, oldest first', () => {
  const queue = buildSetterQueue(
    [
      item(lead('stale-b', '2026-11-20T10:00:00Z'), [call('2026-11-20T10:05:00Z')]),
      item(lead('stale-a', '2026-11-10T10:00:00Z')),
      item(lead('due', '2026-12-04T09:00:00Z')),
    ],
    cadence,
    'UTC',
    now,
  );
  assert.deepEqual(ids(queue.due), ['due']);
  assert.deepEqual(ids(queue.overdue), ['stale-a', 'stale-b']);
});

test('opted-out, do-not-contact, set, won and lost leads never appear', () => {
  const queue = buildSetterQueue(
    [
      item(lead('opted', '2026-12-04T09:00:00Z', { status: 'opted_out' })),
      item(lead('dnc', '2026-12-04T09:00:00Z', { do_not_contact: true })),
      item(lead('set', '2026-12-04T09:00:00Z', { status: 'set' })),
      item(lead('won', '2026-12-04T09:00:00Z', { status: 'won' })),
      item(lead('lost', '2026-11-04T09:00:00Z', { status: 'lost' })),
    ],
    cadence,
    'UTC',
    now,
  );
  assert.deepEqual(queue, { due: [], overdue: [] });
});

test("a lead with today's work done, or with the cadence finished, is in neither list", () => {
  const three = [call('2026-12-04T09:05:00Z'), call('2026-12-04T10:05:00Z'), call('2026-12-04T11:05:00Z')];
  const seven = [...three, ...three, call('2026-12-04T12:00:00Z')];
  const queue = buildSetterQueue(
    [item(lead('done-today', '2026-12-04T09:00:00Z'), three), item(lead('finished', '2026-12-01T09:00:00Z'), seven)],
    cadence,
    'UTC',
    now,
  );
  assert.deepEqual(queue, { due: [], overdue: [] });
});
