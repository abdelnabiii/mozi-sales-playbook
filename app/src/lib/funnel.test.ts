import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FunnelCounts } from './funnel.ts';
import { addCounts, formatMetric, metricValue, reportDifference, segmentOf, standing, targetValue, teamAverage, zeroCounts } from './funnel.ts';
import { addMonthsToKey, lastDays, lastMonths, lastWeeks, periodRange, weekStartKey } from './periods.ts';
import { parseTargetInput, TARGET_DEFS } from './targets.ts';
import { canManageRep, canViewRep } from './team-rules.ts';

const counts = (over: Partial<FunnelCounts>): FunnelCounts => ({ ...zeroCounts(), ...over });

test('metrics follow the chapter 11 formulas and are null with nothing to divide by', () => {
  const c = counts({ dials: 100, connects: 30, conversations: 10, sets: 5, shows: 3, no_shows: 1, closes: 1, held: 3, offers: 3, scheduled: 4, referral_closes: 1, referrals_asked: 2 });
  assert.equal(metricValue('dials', c), 100);
  assert.equal(metricValue('connect_rate', c), 0.3);
  assert.equal(metricValue('conversation_rate', c), 10 / 30);
  assert.equal(metricValue('set_rate', c), 0.5);
  assert.equal(metricValue('show_rate', c), 0.75);
  assert.equal(metricValue('sets_per_close', c), 5);
  assert.equal(metricValue('offer_rate', c), 1);
  assert.equal(metricValue('close_rate', c), 1 / 3);
  assert.equal(metricValue('held_rate', c), 0.75);
  assert.equal(metricValue('referral_share', c), 1);
  assert.equal(metricValue('referrals_per_close', c), 2);
  assert.equal(metricValue('connect_rate', zeroCounts()), null);
  assert.equal(metricValue('sets_per_close', counts({ sets: 4 })), null);
});

test('formatting, stored targets and standing', () => {
  assert.equal(formatMetric('show_rate', 0.666), '67%');
  assert.equal(formatMetric('sets_per_close', 4.26), '4.3');
  assert.equal(formatMetric('dials', 12), '12');
  assert.equal(formatMetric('close_rate', null), '–');
  assert.equal(targetValue('show_rate', 70), 0.7);
  assert.equal(targetValue('sets', 12), 12);
  assert.equal(targetValue('show_rate', null), null);
  assert.equal(standing('show_rate', 0.6, 0.7), 'alert');
  assert.equal(standing('show_rate', 0.7, 0.7), 'ok');
  assert.equal(standing('sets_per_close', 6, 5), 'alert', 'a higher sets per close is worse');
  assert.equal(standing('sets_per_close', 3, 5), 'ok');
  assert.equal(standing('show_rate', null, 0.7), null);
  assert.equal(standing('show_rate', 0.5, null), null);
});

test('the team average pools rates and takes the mean of counts', () => {
  const a = counts({ dials: 100, connects: 10 });
  const b = counts({ dials: 300, connects: 90 });
  assert.equal(teamAverage('connect_rate', [a, b]), 0.25);
  assert.equal(teamAverage('dials', [a, b]), 200);
  assert.equal(teamAverage('dials', []), null);
  assert.equal(teamAverage('show_rate', [a, b]), null);
  assert.equal(addCounts(a, b).dials, 400);
});

test('lead sources split into inbound and outbound; report differences are signed', () => {
  assert.equal(segmentOf('opt_in'), 'inbound');
  assert.equal(segmentOf('walk_in'), 'inbound');
  for (const source of ['cold_list', 'import', 'referral']) assert.equal(segmentOf(source), 'outbound');
  assert.equal(reportDifference(3, 3), null);
  assert.equal(reportDifference(4, 3), 1);
  assert.equal(reportDifference(1, 3), -2);
});

test('periods: weeks start on Monday and each period has the one before it', () => {
  const now = new Date('2026-12-02T15:00:00Z'); // a Wednesday
  assert.equal(weekStartKey('2026-12-02'), '2026-11-30');
  assert.equal(weekStartKey('2026-12-06'), '2026-11-30', 'Sunday belongs to the week that started on Monday');
  assert.equal(weekStartKey('2026-11-30'), '2026-11-30');
  const week = periodRange('this_week', now, 'UTC');
  assert.equal(week.start.toISOString(), '2026-11-30T00:00:00.000Z');
  assert.equal(week.end.toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(week.previous.start.toISOString(), '2026-11-23T00:00:00.000Z');
  assert.equal(week.running, true);
  const last = periodRange('last_week', now, 'UTC');
  assert.deepEqual([last.start.toISOString(), last.end.toISOString(), last.running, last.targetPeriod], ['2026-11-23T00:00:00.000Z', '2026-11-30T00:00:00.000Z', false, 'week']);
  const today = periodRange('today', now, 'UTC');
  assert.equal(today.start.toISOString(), '2026-12-02T00:00:00.000Z');
  assert.equal(today.previous.start.toISOString(), '2026-12-01T00:00:00.000Z');
  const month = periodRange('this_month', now, 'UTC');
  assert.deepEqual([month.start.toISOString(), month.end.toISOString(), month.previous.start.toISOString()], ['2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z']);
  assert.equal(addMonthsToKey('2026-01-15', -1), '2025-12-01');
});

test('periods follow the team time zone', () => {
  const now = new Date('2026-12-01T02:00:00Z'); // still 30 November in New York
  assert.equal(periodRange('today', now, 'America/New_York').start.toISOString(), '2026-11-30T05:00:00.000Z');
  assert.equal(periodRange('this_month', now, 'America/New_York').start.toISOString(), '2026-11-01T04:00:00.000Z');
});

test('buckets: weeks, months and days are contiguous, oldest first, ending now', () => {
  const now = new Date('2026-12-02T15:00:00Z');
  const weeks = lastWeeks(now, 'UTC', 8);
  assert.equal(weeks.length, 8);
  assert.equal(weeks[7].key, '2026-11-30');
  assert.equal(weeks[0].key, '2026-10-12');
  for (let i = 1; i < weeks.length; i += 1) assert.equal(weeks[i].start.getTime(), weeks[i - 1].end.getTime());
  assert.deepEqual(lastMonths(now, 'UTC', 6).map((m) => m.key), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  const days = lastDays(now, 'UTC', 14);
  assert.equal(days[13].key, '2026-12-02');
  assert.equal(days[0].key, '2026-11-19');
});

test('targets: definitions are unique and input parsing never invents a number', () => {
  const keys = TARGET_DEFS.map((d) => `${d.metric}:${d.scope}:${d.period}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(parseTargetInput(''), null);
  assert.equal(parseTargetInput('  '), null);
  assert.equal(parseTargetInput('70'), 70);
  assert.equal(parseTargetInput('2.5'), 2.5);
  assert.equal(parseTargetInput('-1'), undefined);
  assert.equal(parseTargetInput('seventy'), undefined);
  assert.equal(parseTargetInput('1.234'), undefined);
});

test('a manager manages their own reports, top management everyone, and a rep sees only themselves', () => {
  const rep = { id: 5, manager_id: 2 };
  const manager = { id: 2, roles: ['manager'] };
  const otherManager = { id: 3, roles: ['manager'] };
  const exec = { id: 1, roles: ['exec'] };
  const self = { id: 5, roles: ['setter'] };
  const peer = { id: 6, roles: ['setter'] };
  assert.equal(canManageRep(manager, rep), true);
  assert.equal(canManageRep(otherManager, rep), false);
  assert.equal(canManageRep(exec, rep), true);
  assert.equal(canManageRep(self, rep), false);
  assert.equal(canViewRep(self, rep), true);
  assert.equal(canViewRep(peer, rep), false);
  assert.equal(canViewRep(otherManager, rep), false);
  assert.equal(canViewRep(null, rep), false);
  assert.equal(canManageRep({ id: 9, roles: ['manager'] }, { id: 7, manager_id: null }), false, 'a rep with no manager is visible only to top management');
});
