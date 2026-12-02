import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cadenceMessageKeys, cadenceStatus } from './cadence.ts';
import type { CadenceAttempt, CadenceLead } from './cadence.ts';
import { parseCadence } from './settings.ts';

const cadence = parseCadence({}); // 3,2,1,1; text on opt-in; email and text on days 1 and 3
const ZONE = 'Pacific/Auckland'; // UTC+13 in December
const lead = (over: Partial<CadenceLead> = {}): CadenceLead => ({
  status: 'new',
  do_not_contact: false,
  opted_in_at: '2026-12-01T22:00:00Z', // 2 Dec, 11:00 in Auckland
  created_at: '2026-12-01T22:00:00Z',
  email: 'a@example.test',
  phone: '+64 21 000 000',
  ...over,
});
const call = (at: string): CadenceAttempt => ({ channel: 'call', at });
const status = (now: string, attempts: CadenceAttempt[] = [], sentKeys: string[] = [], l = lead(), zone = ZONE) =>
  cadenceStatus({ lead: l, attempts, sentKeys, cadence, zone, now: new Date(now) });

test('a new opt-in is on day 1 with three calls and three messages due', () => {
  const s = status('2026-12-01T22:05:00Z');
  assert.equal(s.day, 1);
  assert.equal(s.callsDueToday, 3);
  assert.equal(s.callsToday, 0);
  assert.equal(s.callsRemainingToday, 3);
  assert.equal(s.state, 'due');
  assert.ok(s.dueNow);
  assert.deepEqual(s.messagesDue.map((m) => m.key), ['opt_in_text', 'day1_email', 'day1_text']);
});

test('the day changes at midnight in the team zone, not in UTC', () => {
  // 10:59 UTC on 2 Dec is 23:59 on 2 Dec in Auckland: still day 1.
  assert.equal(status('2026-12-02T10:59:00Z').day, 1);
  // 11:00 UTC on 2 Dec is 00:00 on 3 Dec in Auckland: day 2, although the UTC date has not changed.
  const s = status('2026-12-02T11:00:00Z');
  assert.equal(s.day, 2);
  assert.equal(s.callsDueToday, 2);
  // The same instants in UTC are both on day 2 (2 Dec follows 1 Dec).
  assert.equal(status('2026-12-02T10:59:00Z', [], [], lead(), 'UTC').day, 2);
});

test('calls made today are counted in the team zone', () => {
  const attempts = [call('2026-12-01T22:10:00Z'), call('2026-12-02T10:30:00Z'), call('2026-12-02T11:30:00Z')];
  // At 12:00 UTC it is 3 Dec in Auckland; only the last call was made "today".
  const s = status('2026-12-02T12:00:00Z', attempts);
  assert.equal(s.callsToday, 1);
  assert.equal(s.callsMade, 3);
  assert.equal(s.callsRemainingToday, 1);
});

test('a call attempt counts once, and texts and emails are not call attempts', () => {
  const attempts = [call('2026-12-01T22:10:00Z'), { channel: 'text', at: '2026-12-01T22:11:00Z' }, { channel: 'email', at: '2026-12-01T22:12:00Z' }];
  const s = status('2026-12-01T23:00:00Z', attempts);
  assert.equal(s.callsToday, 1);
  assert.equal(s.callsRemainingToday, 2);
});

test("today's calls done and messages sent: waiting, not due", () => {
  const attempts = [call('2026-12-01T22:10:00Z'), call('2026-12-01T23:10:00Z'), call('2026-12-02T01:10:00Z')];
  const s = status('2026-12-02T02:00:00Z', attempts, ['opt_in_text', 'day1_email', 'day1_text']);
  assert.equal(s.state, 'waiting');
  assert.equal(s.dueNow, false);
  assert.equal(s.overdue, false);
  // With a message still unsent the lead stays due.
  assert.ok(status('2026-12-02T02:00:00Z', attempts, ['opt_in_text', 'day1_email']).dueNow);
});

test('missed attempts from an earlier day make the lead overdue once today is done', () => {
  // Day 2 (3 Dec in Auckland): one call on day 1, two today. Today is met, day 1 was two short.
  const attempts = [call('2026-12-01T22:10:00Z'), call('2026-12-02T11:30:00Z'), call('2026-12-02T12:30:00Z')];
  const s = status('2026-12-02T13:00:00Z', attempts);
  assert.equal(s.callsRemainingToday, 0);
  assert.equal(s.state, 'overdue');
  assert.ok(s.overdue);
});

test('after the last cadence day an unfinished lead is overdue with nothing due today', () => {
  const s = status('2026-12-10T00:00:00Z', [call('2026-12-01T22:10:00Z')]);
  assert.ok(s.day > 4);
  assert.equal(s.callsDueToday, 0);
  assert.equal(s.state, 'overdue');
  assert.deepEqual(s.messagesDue, []);
});

test('the cadence is finished after the last attempt', () => {
  const six = [
    call('2026-12-01T22:10:00Z'), call('2026-12-01T23:10:00Z'), call('2026-12-02T01:10:00Z'), // day 1
    call('2026-12-02T20:00:00Z'), call('2026-12-02T22:00:00Z'), // day 2
    call('2026-12-03T20:00:00Z'), // day 3
  ];
  const day4 = '2026-12-04T20:00:00Z';
  const before = status(day4, six);
  assert.equal(before.day, 4);
  assert.equal(before.finished, false);
  assert.equal(before.callsRemainingToday, 1);
  const after = status('2026-12-04T21:00:00Z', [...six, call(day4)]);
  assert.equal(after.callsMade, 7);
  assert.ok(after.finished);
  assert.equal(after.state, 'finished');
  assert.equal(after.dueNow, false);
  assert.equal(after.overdue, false);
  assert.deepEqual(after.messagesDue, []);
});

test('day 3 asks for an email and a text; day 2 asks for none', () => {
  assert.deepEqual(status('2026-12-02T20:00:00Z').messagesDue, []);
  assert.deepEqual(status('2026-12-03T20:00:00Z').messagesDue.map((m) => m.key), ['day3_email', 'day3_text']);
  assert.deepEqual(status('2026-12-03T20:00:00Z', [], ['day3_email']).messagesDue.map((m) => m.key), ['day3_text']);
});

test('no text is due without a phone number, no email without an address, no opt-in text without an opt-in', () => {
  assert.deepEqual(status('2026-12-01T22:05:00Z', [], [], lead({ phone: null })).messagesDue.map((m) => m.key), ['day1_email']);
  assert.deepEqual(status('2026-12-01T22:05:00Z', [], [], lead({ email: '' })).messagesDue.map((m) => m.key), ['opt_in_text', 'day1_text']);
  assert.deepEqual(
    status('2026-12-01T22:05:00Z', [], [], lead({ opted_in_at: null })).messagesDue.map((m) => m.key),
    ['day1_email', 'day1_text'],
  );
});

test('opted-out and do-not-contact leads are never due', () => {
  for (const l of [lead({ status: 'opted_out' }), lead({ do_not_contact: true }), lead({ status: 'working', do_not_contact: true })]) {
    for (const now of ['2026-12-01T22:05:00Z', '2026-12-03T20:00:00Z', '2026-12-20T00:00:00Z']) {
      const s = status(now, [], [], l);
      assert.equal(s.active, false);
      assert.equal(s.state, 'inactive');
      assert.equal(s.dueNow, false);
      assert.equal(s.overdue, false);
      assert.equal(s.callsRemainingToday, 0);
      assert.deepEqual(s.messagesDue, []);
    }
  }
});

test('leads that have left the setter (set, won, lost, pipeline, unqualified) are not in the cadence', () => {
  for (const st of ['set', 'won', 'lost', 'pipeline', 'unqualified']) {
    assert.equal(status('2026-12-01T22:05:00Z', [], [], lead({ status: st })).active, false);
  }
  assert.ok(status('2026-12-01T22:05:00Z', [], [], lead({ status: 'working' })).active);
});

test('the cadence follows the settings', () => {
  const custom = parseCadence({ 'cadence.calls_per_day': '1,1', 'cadence.text_on_opt_in': 'false', 'cadence.email_days': '2', 'cadence.text_days': '' });
  const s = cadenceStatus({ lead: lead(), attempts: [], cadence: custom, zone: ZONE, now: new Date('2026-12-01T22:05:00Z') });
  assert.equal(s.callsDueToday, 1);
  assert.equal(s.callsTotal, 2);
  assert.deepEqual(s.messagesDue, []);
  assert.deepEqual(cadenceMessageKeys(custom), ['day2_email']);
  assert.deepEqual(cadenceMessageKeys(cadence), ['opt_in_text', 'day1_email', 'day3_email', 'day1_text', 'day3_text']);
});
