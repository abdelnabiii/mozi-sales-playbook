import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RampThresholds, RampWeek } from './ramp.ts';
import { blockingCap, capLines, currentGate, deadlineStatus, evaluateCloserRamp, evaluateSetterRamp, GATES, hasActiveRecord, isBehind, isGate, nextGate, parseRampThresholds, RAMP_SETTING_KEYS, RAMP_SETTINGS, rampCapsEnforced } from './ramp.ts';
import { cleanScores, stageScores, weakestStage } from './scorecard.ts';

// The source team's figures: the defaults in RAMP_SETTINGS, which migration 005 also inserts.
const SOURCE: Record<string, string> = Object.fromEntries(RAMP_SETTING_KEYS.map((key) => [key, RAMP_SETTINGS[key].value]));
const t: RampThresholds = parseRampThresholds(SOURCE);
const week = (over: Partial<RampWeek>): RampWeek => ({ connects: 0, conversations: 0, sets: 0, shows: 0, no_shows: 0, set_closes: 0, held: 0, offers: 0, closes: 0, self_closes: 0, ...over });
const status = (results: { gate: string; status: string }[]) => Object.fromEntries(results.map((r) => [r.gate, r.status]));

test('thresholds parse from settings; empty is not set', () => {
  assert.equal(t['ramp.setter_gate1_connect_cap'], 30);
  assert.equal(t['ramp.min_shows_for_rate'], null);
  assert.equal(parseRampThresholds({})['ramp.setter_gate2_min_show_rate'], null);
  assert.equal(t['ramp.closer_min_offer_rate'], 90);
  assert.equal(RAMP_SETTING_KEYS.filter((key) => RAMP_SETTINGS[key].sourceFigure).length, 15);
});

test('setter gate 1: conversations from connects and the week of sets', () => {
  const met = evaluateSetterRamp([week({ connects: 150, conversations: 50, sets: 10 })], t)[0];
  assert.equal(met.status, 'met');
  assert.deepEqual(met.missing, []);
  assert.equal(met.cap, '30 connects a day');
  const fewSets = evaluateSetterRamp([week({ connects: 150, conversations: 50, sets: 7 })], t)[0];
  assert.equal(fewSets.status, 'not_met');
  assert.equal(fewSets.missing.length, 1);
  assert.match(fewSets.missing[0], /Sets in the week: 7, needs at least 10/);
  const thin = evaluateSetterRamp([week({ connects: 150, conversations: 30, sets: 12 })], t)[0];
  assert.equal(thin.status, 'not_met');
  assert.match(thin.missing[0], /20%, needs at least 33%/);
});

test('setter gates with no weeks or no connects: not enough data, and it says what is missing', () => {
  const none = evaluateSetterRamp([], t);
  assert.deepEqual(status(none), { gate1: 'not_enough_data', gate2: 'not_enough_data', fully_ramped: 'not_enough_data' });
  assert.ok(none[0].missing.length > 0);
  // Sets are short, so the gate is not met even though the conversation share cannot be judged yet.
  assert.equal(evaluateSetterRamp([week({ sets: 2 })], t)[0].status, 'not_met');
  assert.equal(evaluateSetterRamp([week({ sets: 11 })], t)[0].status, 'not_enough_data');
});

test('setter gate 2: show rate against the threshold, on the latest week', () => {
  const at60 = evaluateSetterRamp([week({ shows: 1, no_shows: 9 }), week({ shows: 6, no_shows: 4 })], t)[1];
  assert.equal(at60.status, 'met', 'the latest week counts, and exactly 60% clears');
  assert.equal(at60.cap, '3 sets a day');
  assert.equal(evaluateSetterRamp([week({ shows: 5, no_shows: 5 })], t)[1].status, 'not_met');
  assert.equal(evaluateSetterRamp([week({ sets: 5 })], t)[1].status, 'not_enough_data');
  // With a minimum number of appointments set, a rate on too few does not count.
  const strict = { ...t, 'ramp.min_shows_for_rate': 5 };
  assert.equal(evaluateSetterRamp([week({ shows: 3, no_shows: 0 })], strict)[1].status, 'not_enough_data');
  assert.equal(evaluateSetterRamp([week({ shows: 5, no_shows: 0 })], strict)[1].status, 'met');
});

test('fully ramped needs more than each figure, not equal to it', () => {
  const equal = evaluateSetterRamp([week({ sets: 12, shows: 7, no_shows: 3, set_closes: 3 })], t)[2];
  assert.equal(equal.status, 'not_met');
  assert.equal(equal.missing.length, 3);
  const above = evaluateSetterRamp([week({ sets: 13, shows: 8, no_shows: 2, set_closes: 4 })], t)[2];
  assert.equal(above.status, 'met');
  assert.equal(above.cap, null);
});

test('an empty threshold can never be met', () => {
  const unset = { ...t, 'ramp.setter_gate2_min_show_rate': null };
  const result = evaluateSetterRamp([week({ shows: 9, no_shows: 1 })], unset)[1];
  assert.equal(result.status, 'not_enough_data');
  assert.match(result.missing[0], /no threshold is set/);
  assert.equal(result.cap, '3 sets a day');
});

test('closer gate 1: self-set closes for consecutive weeks', () => {
  const three = [week({ self_closes: 2 }), week({ self_closes: 3 }), week({ self_closes: 2 })];
  assert.equal(evaluateCloserRamp(three, t)[0].status, 'met');
  assert.equal(evaluateCloserRamp([week({ self_closes: 2 }), week({ self_closes: 2 })], t)[0].status, 'not_enough_data', 'two good weeks, a third still to come');
  const broken = evaluateCloserRamp([week({ self_closes: 3 }), week({ self_closes: 0 }), week({ self_closes: 2 })], t)[0];
  assert.equal(broken.status, 'not_met');
  assert.match(broken.missing.join(' '), /Consecutive weeks at that rate: 1, needs at least 3/);
  assert.equal(evaluateCloserRamp([week({}), week({}), week({ self_closes: 1 })], t)[0].status, 'not_met');
  assert.equal(evaluateCloserRamp(three, t)[0].cap, '1 self-set a day');
});

test('closer outbound rotation: show, offer and close thresholds; inbound is the manager\'s decision', () => {
  const good = week({ shows: 8, no_shows: 2, held: 8, offers: 8, closes: 3 });
  const results = evaluateCloserRamp([good], t);
  assert.equal(results[1].status, 'met');
  assert.equal(results[2].status, 'met');
  assert.equal(results[3].status, 'not_enough_data');
  assert.equal(results[3].manual, true);
  const lowOffer = evaluateCloserRamp([week({ shows: 8, no_shows: 2, held: 8, offers: 6, closes: 3 })], t)[1];
  assert.equal(lowOffer.status, 'not_met');
  assert.match(lowOffer.missing[0], /Offer rate: 75%, needs at least 90%/);
  const at30 = evaluateCloserRamp([week({ shows: 10, no_shows: 0, held: 10, offers: 10, closes: 3 })], t)[1];
  assert.equal(at30.status, 'not_met', 'the close rate must be above 30%, not equal');
  assert.equal(evaluateCloserRamp([week({})], t)[1].status, 'not_enough_data');
});

test('the current gate is the first not cleared, and behind means its figures are clearly not met', () => {
  assert.equal(currentGate('setter', []), 'gate1');
  assert.equal(currentGate('setter', ['gate1']), 'gate2');
  assert.equal(currentGate('setter', ['gate1', 'gate2', 'fully_ramped']), null);
  assert.equal(currentGate('closer', ['self_sets']), 'outbound_low');
  assert.equal(isGate('setter', 'gate2'), true);
  assert.equal(isGate('setter', 'inbound'), false);
  assert.equal(GATES.closer.length, 4);
  const results = evaluateSetterRamp([week({ connects: 150, conversations: 50, sets: 10, shows: 2, no_shows: 8 })], t);
  assert.equal(isBehind(results, []), false, 'gate 1 is met');
  assert.equal(isBehind(results, ['gate1']), true, 'gate 2 is not met');
  assert.equal(isBehind(evaluateSetterRamp([], t), []), false, 'missing data is not behind');
});

test('scorecard: the weakest stage is the lowest average, earliest stage on a tie, null when unscored', () => {
  const criteria = [
    { key: 'i1', stage: 'Introduction' }, { key: 'i2', stage: 'Introduction' },
    { key: 'd1', stage: 'Discovery' }, { key: 'd2', stage: 'Discovery' },
    { key: 'c1', stage: 'Close' },
  ];
  assert.equal(weakestStage(criteria, {}), null);
  assert.equal(weakestStage(criteria, { i1: 'met', i2: 'met', d1: 'partly', d2: 'not_met', c1: 'partly' }), 'Discovery');
  assert.equal(weakestStage(criteria, { i1: 'partly', i2: 'partly', d1: 'partly', c1: 'partly' }), 'Introduction');
  assert.equal(weakestStage(criteria, { i1: 'met', c1: 'not_met' }), 'Close');
  assert.equal(weakestStage(criteria, { i1: 'met', d1: 'nonsense' }), 'Introduction');
  const stages = stageScores(criteria, { i1: 'met', i2: 'not_met' });
  assert.deepEqual(stages[0], { stage: 'Introduction', scored: 2, of: 2, average: 1 });
  assert.equal(stages[1].average, null);
  assert.deepEqual(cleanScores(criteria, { i1: 'met', zz: 'met', d1: 'bad' }), { i1: 'met' });
});

test('the defaults in code are the ones migration 005 inserts', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../../db/migrations/005_manager_tools.sql', import.meta.url), 'utf8');
  const seeded = Object.fromEntries([...sql.matchAll(/\('(ramp\.[a-z0-9_]+)', '(\d*)'\)/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(seeded, SOURCE);
});

// ---------- caps ----------

const zero = { connects: 0, sets: 0, self_sets: 0 };
const inProgress = (track: string, gate: string) => ({ track, gate, status: 'in_progress' });

test('a person with no ramp record is never capped', () => {
  assert.deepEqual(capLines({ records: [], thresholds: t, counts: { connects: 500, sets: 50, self_sets: 9 }, enforce: true, overridden: false }), []);
});

test('a cleared gate carries no cap', () => {
  const records = [{ track: 'setter', gate: 'gate1', status: 'cleared' }, { track: 'setter', gate: 'gate2', status: 'cleared' }];
  assert.deepEqual(capLines({ records, thresholds: t, counts: { connects: 500, sets: 50, self_sets: 9 }, enforce: true, overridden: false }), []);
  assert.equal(hasActiveRecord(records, 'setter', 'gate1'), false);
});

test('setter gate 1 caps connects a day; under the cap nothing is blocked', () => {
  const lines = capLines({ records: [inProgress('setter', 'gate1')], thresholds: t, counts: { ...zero, connects: 29 }, enforce: true, overridden: false });
  assert.equal(lines.length, 1);
  assert.deepEqual({ kind: lines[0].kind, cap: lines[0].cap, count: lines[0].count, reached: lines[0].reached, blocked: lines[0].blocked }, { kind: 'connects', cap: 30, count: 29, reached: false, blocked: false });
  assert.equal(blockingCap(lines, 'connects'), null);
});

test('when the count reaches the cap, further connects are blocked for the day', () => {
  const lines = capLines({ records: [inProgress('setter', 'gate1')], thresholds: t, counts: { ...zero, connects: 30 }, enforce: true, overridden: false });
  assert.equal(lines[0].reached, true);
  assert.equal(lines[0].blocked, true);
  assert.match(lines[0].message, /30 of 30 connects today\. The cap is reached\. No further connect can be logged today\./);
  assert.equal(blockingCap(lines, 'connects')?.cap, 30);
  // Gate 1 says nothing about bookings.
  assert.equal(blockingCap(lines, 'sets'), null);
});

test('setter gate 2 caps sets a day, and closer gate 1 caps self-set appointments a day', () => {
  const setter = capLines({ records: [inProgress('setter', 'gate2')], thresholds: t, counts: { ...zero, connects: 90, sets: 3 }, enforce: true, overridden: false });
  assert.deepEqual(setter.map((line) => [line.kind, line.cap, line.blocked]), [['sets', 3, true]]);
  const closer = capLines({ records: [inProgress('closer', 'self_sets')], thresholds: t, counts: { ...zero, self_sets: 1 }, enforce: true, overridden: false });
  assert.deepEqual(closer.map((line) => [line.kind, line.cap, line.blocked]), [['self_sets', 1, true]]);
  assert.match(closer[0].message, /closer gate 1: 1 of 1 self-set appointments today/);
});

test("a manager's override for the day lifts the block but still shows the cap as reached", () => {
  const lines = capLines({ records: [inProgress('setter', 'gate1')], thresholds: t, counts: { ...zero, connects: 31 }, enforce: true, overridden: true });
  assert.equal(lines[0].reached, true);
  assert.equal(lines[0].blocked, false);
  assert.equal(lines[0].overridden, true);
  assert.match(lines[0].message, /lifted for today/);
});

test('with enforcement switched off nothing is blocked', () => {
  const lines = capLines({ records: [inProgress('setter', 'gate1')], thresholds: t, counts: { ...zero, connects: 40 }, enforce: false, overridden: false });
  assert.equal(lines[0].reached, true);
  assert.equal(lines[0].blocked, false);
  assert.match(lines[0].message, /Enforcement is switched off/);
  assert.equal(rampCapsEnforced({}), true);
  assert.equal(rampCapsEnforced({ 'ramp.enforce_caps': 'true' }), true);
  assert.equal(rampCapsEnforced({ 'ramp.enforce_caps': 'false' }), false);
});

test('a cap with no figure set does not apply', () => {
  const none = parseRampThresholds({ ...SOURCE, 'ramp.setter_gate1_connect_cap': '' });
  assert.deepEqual(capLines({ records: [inProgress('setter', 'gate1')], thresholds: none, counts: { ...zero, connects: 99 }, enforce: true, overridden: false }), []);
});

test('the next gate follows the order of the track', () => {
  assert.equal(nextGate('setter', 'gate1'), 'gate2');
  assert.equal(nextGate('setter', 'fully_ramped'), null);
  assert.equal(nextGate('closer', 'self_sets'), 'outbound_low');
  assert.equal(nextGate('setter', 'nonsense'), null);
});

// ---------- the fully ramped deadline ----------

test('days since the start are shown against the deadline, and a rep past it who is not fully ramped is flagged', () => {
  const now = new Date('2026-03-31T12:00:00Z');
  const started = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000);
  assert.deepEqual(deadlineStatus({ startedAt: started(45), now, zone: 'UTC', deadlineDays: 60, fullyRamped: false }), { days: 45, deadline: 60, overdue: false });
  assert.deepEqual(deadlineStatus({ startedAt: started(60), now, zone: 'UTC', deadlineDays: 60, fullyRamped: false }), { days: 60, deadline: 60, overdue: false });
  assert.deepEqual(deadlineStatus({ startedAt: started(61), now, zone: 'UTC', deadlineDays: 60, fullyRamped: false }), { days: 61, deadline: 60, overdue: true });
  // Fully ramped, or no deadline set: never flagged.
  assert.equal(deadlineStatus({ startedAt: started(200), now, zone: 'UTC', deadlineDays: 60, fullyRamped: true }).overdue, false);
  assert.deepEqual(deadlineStatus({ startedAt: started(200), now, zone: 'UTC', deadlineDays: null, fullyRamped: false }), { days: 200, deadline: null, overdue: false });
  assert.equal(t['ramp.setter_full_deadline_days'], 60);
});
