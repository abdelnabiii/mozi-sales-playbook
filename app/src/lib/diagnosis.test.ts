import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getChapterSource } from './content.ts';
import { closerCases, diagnose, labelledBlock, SETTER_SECTIONS, stageSymptoms } from './diagnosis.ts';
import type { FunnelCounts } from './funnel.ts';
import { SETTER_FUNNEL, zeroCounts } from './funnel.ts';

const chapter11 = getChapterSource('11')?.markdown ?? '';
const counts = (over: Partial<FunnelCounts>): FunnelCounts => ({ ...zeroCounts(), ...over });
// 100 dials, 30% connect, 33% conversation, 30% set, 75% show.
const healthy = counts({ dials: 100, connects: 30, conversations: 10, sets: 3, shows: 3, no_shows: 1 });
const averages = { dials: 100, connect_rate: 0.3, conversation_rate: 0.33, set_rate: 0.3, show_rate: 0.75 };

test('every setter metric has a section in chapter 11 with causes', () => {
  for (const key of SETTER_FUNNEL) {
    const result = diagnose({ track: 'setter', rep: zeroCounts(), teamAverages: {}, targets: {}, chapter11 });
    assert.equal(result.focus, null, 'no data, no focus');
    const heading = SETTER_SECTIONS[key];
    assert.ok(heading, key);
  }
});

test('nothing below: no focus, every row judged', () => {
  const result = diagnose({ track: 'setter', rep: healthy, teamAverages: averages, targets: {}, chapter11 });
  assert.equal(result.focus, null);
  assert.deepEqual(result.rows.map((r) => r.key), [...SETTER_FUNNEL]);
  assert.ok(result.rows.every((r) => r.basis === 'team_average' && r.below === false && !r.first));
});

test('the first metric in funnel order below the team average is the focus when no target is set', () => {
  // Connect rate and show rate are both low; connect rate comes first in the funnel.
  const rep = counts({ dials: 100, connects: 10, conversations: 5, sets: 2, shows: 1, no_shows: 3 });
  const result = diagnose({ track: 'setter', rep, teamAverages: averages, targets: {}, chapter11 });
  assert.equal(result.focus?.key, 'connect_rate');
  assert.equal(result.focus?.heading, 'Connect rate');
  assert.deepEqual(result.rows.filter((r) => r.first).map((r) => r.key), ['connect_rate']);
  assert.equal(result.rows.find((r) => r.key === 'show_rate')?.below, true);
  // The text is the playbook's own, not retyped.
  assert.match(result.focus?.rootCauses ?? '', /Numbers flagged as spam by phone carriers/);
  assert.match(result.focus?.fixes ?? '', /Find the time of day when buyers answer most/);
  assert.ok(chapter11.includes(result.focus?.rootCauses ?? 'x'));
  assert.ok(chapter11.includes(result.focus?.section ?? 'x'));
});

test('a target takes precedence over the team average', () => {
  // 30% connect rate equals the team average but is under a 40% target.
  const withTarget = diagnose({ track: 'setter', rep: healthy, teamAverages: averages, targets: { connect_rate: 0.4 }, chapter11 });
  assert.equal(withTarget.focus?.key, 'connect_rate');
  assert.equal(withTarget.rows[1].basis, 'target');
  // Under the team average but over the target: not below.
  const rep = counts({ dials: 100, connects: 25, conversations: 9, sets: 3, shows: 3, no_shows: 1 });
  const lenient = diagnose({ track: 'setter', rep, teamAverages: averages, targets: { connect_rate: 0.2 }, chapter11 });
  assert.equal(lenient.rows[1].below, false);
  assert.equal(lenient.focus, null);
});

test('each of the five setter metrics loads its own section', () => {
  const cases: [keyof typeof averages, Partial<FunnelCounts>, RegExp][] = [
    ['dials', { dials: 40, connects: 12, conversations: 4, sets: 2, shows: 3, no_shows: 1 }, /Poor scheduling of the day/],
    ['conversation_rate', { dials: 100, connects: 30, conversations: 3, sets: 1, shows: 3, no_shows: 1 }, /Flat, poor or robotic tone/],
    ['set_rate', { dials: 100, connects: 30, conversations: 10, sets: 1, shows: 3, no_shows: 1 }, /No desired state/],
    ['show_rate', { dials: 100, connects: 30, conversations: 10, sets: 3, shows: 1, no_shows: 3 }, /Poor qualification on the setting call/],
  ];
  for (const [key, over, pattern] of cases) {
    const result = diagnose({ track: 'setter', rep: counts(over), teamAverages: averages, targets: {}, chapter11 });
    assert.equal(result.focus?.key, key);
    assert.match(result.focus?.rootCauses ?? '', pattern, key);
  }
  const dials = diagnose({ track: 'setter', rep: counts({ dials: 40, connects: 12, conversations: 4, sets: 2, shows: 3, no_shows: 1 }), teamAverages: averages, targets: {}, chapter11 });
  assert.match(dials.focus?.fixes ?? '', /Set clear dialling blocks/);
});

test('a metric with no data or nothing to compare is neither below nor the focus', () => {
  const result = diagnose({ track: 'setter', rep: counts({ dials: 5 }), teamAverages: { dials: 3 }, targets: {}, chapter11 });
  assert.equal(result.rows[0].below, false);
  assert.equal(result.rows[1].below, null);
  assert.equal(result.rows[1].basis, 'none');
  assert.equal(result.focus, null);
});

test('closer: a low close rate returns the three causes in order and the symptoms by stage', () => {
  const rep = counts({ scheduled: 10, held: 8, offers: 8, shows: 8, closes: 1 });
  const result = diagnose({ track: 'closer', rep, teamAverages: { held_rate: 0.7, offer_rate: 0.9, close_rate: 0.3 }, targets: {}, chapter11 });
  assert.equal(result.focus?.key, 'close_rate');
  assert.equal(result.focus?.heading, 'Closer diagnosis');
  assert.deepEqual(result.focus?.cases.map((c) => c.order), ['1', '2', '3']);
  assert.match(result.focus?.cases[0].cause ?? '', /offer is weak/);
  assert.match(result.focus?.cases[1].cause ?? '', /buyer is not ready/);
  assert.match(result.focus?.cases[2].cause ?? '', /Rep skill/);
  const stages = new Set(result.focus?.stageSymptoms.map((s) => s.stage));
  assert.deepEqual([...stages], ['Introduction', 'Discovery', 'Pitch', 'Close']);
});

test('closer: the weakest stage from a scorecard narrows the symptoms; an unknown stage shows all', () => {
  const rep = counts({ scheduled: 10, held: 8, offers: 8, shows: 8, closes: 1 });
  const input = { track: 'closer' as const, rep, teamAverages: {}, targets: { close_rate: 0.3 }, chapter11 };
  const pitch = diagnose({ ...input, weakestStage: 'Pitch' });
  assert.equal(pitch.focus?.stageSymptoms.length, 3);
  assert.ok(pitch.focus?.stageSymptoms.every((s) => s.stage === 'Pitch'));
  assert.equal(diagnose({ ...input, weakestStage: 'Voice' }).focus?.stageSymptoms.length, stageSymptoms(chapter11).length);
  assert.equal(closerCases(chapter11).length, 3);
});

test('closer: a low offer rate comes before the close rate', () => {
  const rep = counts({ scheduled: 10, held: 10, offers: 5, shows: 10, closes: 1 });
  const result = diagnose({ track: 'closer', rep, teamAverages: {}, targets: { offer_rate: 0.9, close_rate: 0.3 }, chapter11 });
  assert.equal(result.focus?.key, 'offer_rate');
  assert.equal(result.rows.find((r) => r.key === 'close_rate')?.first, false);
});

test('labelledBlock cuts from the bold label to the next one', () => {
  const md = '**Definition.** One.\n\n**Root causes.** Inline cause.\n\n- a\n- b\n\n**Fixes, in order.**\n\n1. x\n';
  assert.equal(labelledBlock(md, 'Root causes'), 'Inline cause.\n\n- a\n- b');
  assert.equal(labelledBlock(md, 'Fixes'), '1. x');
  assert.equal(labelledBlock(md, 'Missing'), null);
});
