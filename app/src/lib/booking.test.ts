import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateBooking } from './booking.ts';
import type { QualificationTests } from './booking.ts';
import { dayBounds, dayDiff, toLocalInput, zonedToUtc } from './time.ts';

const ZONE = 'America/New_York'; // UTC-5 in December
const now = new Date('2026-12-02T20:00:00Z'); // 2 Dec, 15:00 in New York
const allYes: QualificationTests = { budget: 'yes', authority: 'yes', need: 'yes', timing: 'yes' };
const check = (local: string, over: Partial<Parameters<typeof validateBooking>[0]> = {}) =>
  validateBooking({
    scheduledAt: zonedToUtc(local, ZONE),
    now,
    zone: ZONE,
    maxDays: 4,
    qualification: allYes,
    decisionMakersConfirmed: true,
    ...over,
  });
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

test('today and tomorrow are accepted without a warning', () => {
  for (const local of ['2026-12-02T16:30', '2026-12-03T09:00', '2026-12-03T23:59']) {
    const result = check(local);
    assert.ok(result.ok, local);
    assert.deepEqual(result.warnings, []);
  }
  assert.equal(check('2026-12-02T16:30').daysOut, 0);
  assert.equal(check('2026-12-03T23:59').daysOut, 1);
});

test('days are counted in the team zone', () => {
  // 03:00 UTC on 3 Dec is still 2 Dec (22:00) in New York: today, not tomorrow.
  const result = validateBooking({ scheduledAt: new Date('2026-12-03T03:00:00Z'), now, zone: ZONE, maxDays: 4, qualification: allYes, decisionMakersConfirmed: true });
  assert.equal(result.daysOut, 0);
});

test('beyond tomorrow and inside the window: allowed with a warning', () => {
  for (const [local, days] of [['2026-12-04T10:00', 2], ['2026-12-06T10:00', 4]] as const) {
    const result = check(local);
    assert.ok(result.ok);
    assert.equal(result.daysOut, days);
    assert.deepEqual(codes(result.warnings), ['beyond_tomorrow']);
  }
});

test('beyond the window is blocked for a rep', () => {
  const result = check('2026-12-08T10:00');
  assert.equal(result.ok, false);
  assert.equal(result.daysOut, 6);
  assert.deepEqual(codes(result.errors), ['beyond_window']);
  // A rep cannot override, even by sending the flag.
  assert.equal(check('2026-12-08T10:00', { override: true }).ok, false);
  assert.equal(check('2026-12-07T10:00').ok, false); // 5 days
});

test('a manager or top management can override the window, and must ask to', () => {
  assert.equal(check('2026-12-08T10:00', { canOverride: true }).ok, false);
  const result = check('2026-12-08T10:00', { canOverride: true, override: true });
  assert.ok(result.ok);
  assert.ok(result.overridden);
  assert.deepEqual(codes(result.warnings), ['window_overridden']);
});

test('the window follows the setting', () => {
  assert.equal(check('2026-12-04T10:00', { maxDays: 1 }).ok, false);
  assert.ok(check('2026-12-08T10:00', { maxDays: 6 }).ok);
});

test('a missing, malformed or past time is blocked', () => {
  assert.deepEqual(codes(check('not a time').errors), ['invalid_time']);
  assert.deepEqual(codes(check('2026-12-02T14:00').errors), ['in_past']);
  assert.deepEqual(codes(check('2026-11-30T14:00').errors), ['in_past']);
});

test('any unknown test blocks the booking, and so does no recorded qualification', () => {
  for (const key of ['budget', 'authority', 'need', 'timing'] as const) {
    const result = check('2026-12-03T09:00', { qualification: { ...allYes, [key]: 'unknown' } });
    assert.equal(result.ok, false, key);
    assert.deepEqual(codes(result.errors), ['tests_unknown']);
    assert.match(result.errors[0].message, new RegExp(key));
  }
  assert.deepEqual(codes(check('2026-12-03T09:00', { qualification: null }).errors), ['tests_unknown']);
});

test('budget no blocks; another test recorded as no only warns', () => {
  const result = check('2026-12-03T09:00', { qualification: { ...allYes, budget: 'no' } });
  assert.deepEqual(codes(result.errors), ['budget_no']);
  const soft = check('2026-12-03T09:00', { qualification: { ...allYes, authority: 'no' } });
  assert.ok(soft.ok);
  assert.deepEqual(codes(soft.warnings), ['test_not_met']);
});

test('decision makers must be confirmed', () => {
  assert.deepEqual(codes(check('2026-12-03T09:00', { decisionMakersConfirmed: false }).errors), ['decision_makers']);
});

test('an override does not lift the qualification rules', () => {
  const result = check('2026-12-08T10:00', { canOverride: true, override: true, qualification: { ...allYes, budget: 'no' }, decisionMakersConfirmed: false });
  assert.deepEqual(codes(result.errors), ['budget_no', 'decision_makers']);
});

test('time helpers: zone conversion round-trips, including across a clock change', () => {
  assert.equal(zonedToUtc('2026-12-03T09:00', ZONE)?.toISOString(), '2026-12-03T14:00:00.000Z');
  assert.equal(zonedToUtc('2026-07-03T09:00', ZONE)?.toISOString(), '2026-07-03T13:00:00.000Z');
  assert.equal(zonedToUtc('2026-12-03T09:00', 'UTC')?.toISOString(), '2026-12-03T09:00:00.000Z');
  assert.equal(toLocalInput(new Date('2026-12-03T14:00:00Z'), ZONE), '2026-12-03T09:00');
  assert.equal(zonedToUtc('2026-11-01T12:00', ZONE)?.toISOString(), '2026-11-01T17:00:00.000Z'); // the day clocks go back
  assert.equal(zonedToUtc('2026-02-30T09:00', ZONE), null);
  assert.equal(zonedToUtc('tomorrow', ZONE), null);
  assert.equal(dayDiff('2026-12-02T20:00:00Z', '2026-12-03T04:59:00Z', ZONE), 0);
  assert.equal(dayDiff('2026-12-02T20:00:00Z', '2026-12-03T05:00:00Z', ZONE), 1);
  const { start, end } = dayBounds(now, ZONE);
  assert.equal(start.toISOString(), '2026-12-02T05:00:00.000Z');
  assert.equal(end.toISOString(), '2026-12-03T05:00:00.000Z');
});
