import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getChapterSource } from './content.ts';
import {
  benchmarkGroups, funnelWorksheet, huddleAgenda, managerChecklist, oneToOneAgenda, parseBulletList, parseNumberedList, parseTables,
  pipelineInspection, rampGateRows, scorecardCriteria, scorecardStages, themeForDay, weekdayName, weekdayThemes,
} from './content-tables.ts';

const chapter = (num: string) => getChapterSource(num)?.markdown ?? '';

test('parseTables reads heading and rows, skips the separator and fenced code', () => {
  const md = ['text', '| A | B |', '| --- | :---: |', '| 1 | 2 |', '| 3 | |', '', '```', '| not | a table |', '| --- | --- |', '| x | y |', '```', '| C |', '| --- |', '| z |'].join('\n');
  const tables = parseTables(md);
  assert.equal(tables.length, 2);
  assert.deepEqual(tables[0], { head: ['A', 'B'], rows: [['1', '2'], ['3', '']] });
  assert.deepEqual(tables[1], { head: ['C'], rows: [['z']] });
});

test('numbered and bulleted lists stop at the end of the first list', () => {
  assert.deepEqual(parseNumberedList('Intro\n\n1. One\n2. Two\n\nAfter.\n\n1. Other'), ['One', 'Two']);
  assert.deepEqual(parseBulletList('Intro\n\n- a\n- b\n\nAfter\n- c'), ['a', 'b']);
});

test('scorecard criteria come from chapter 10 by stage, without the result row', () => {
  const criteria = scorecardCriteria(chapter('10'));
  assert.deepEqual(scorecardStages(criteria), ['Introduction', 'Discovery', 'Pitch', 'Close', 'Voice']);
  assert.equal(criteria.length, 16);
  assert.equal(criteria[0].key, 'introduction-1');
  assert.equal(new Set(criteria.map((c) => c.key)).size, criteria.length);
  assert.ok(criteria.every((c) => c.criterion.length > 10 && !/\[SCORE\]|\[STAGE\]/.test(c.criterion)));
  assert.equal(criteria.filter((c) => c.stage === 'Discovery').length, 5);
});

test('weekday themes run Monday to Saturday and map from a date', () => {
  const themes = weekdayThemes(chapter('10'));
  assert.deepEqual(themes.map((t) => t.day), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
  assert.equal(themes[0].theme, 'Introduction');
  assert.equal(themes[5].theme, 'Pipeline review');
  assert.equal(weekdayName('2026-12-02'), 'Wednesday');
  assert.equal(themeForDay(chapter('10'), '2026-12-02')?.theme, 'Pitch');
  assert.equal(themeForDay(chapter('10'), '2026-12-06'), null, 'Sunday has no row');
});

test('the manager checklist has one keyed item per table row', () => {
  const items = managerChecklist(chapter('10'));
  assert.equal(items.length, 21);
  assert.equal(new Set(items.map((i) => i.key)).size, 21);
  assert.equal(items[0].block, 'Morning review');
  for (const block of ['End of day', 'Pipeline inspection', 'Group call review', 'Office hours']) {
    assert.ok(items.some((i) => i.block === block), block);
  }
  assert.ok(items.every((i) => !i.item.includes('[ ]')));
});

test('the huddle agenda, one-to-one agenda and pipeline inspection lists are read from chapter 10', () => {
  const huddle = huddleAgenda(chapter('10'));
  assert.equal(huddle.length, 4);
  assert.match(huddle[0].item, /^Shout-outs/);
  const agenda = oneToOneAgenda(chapter('10'));
  assert.deepEqual(agenda.map((a) => a.title), ['Personal check-in', "Last week's focus", 'Data', "This week's one focus", 'Action items']);
  assert.ok(agenda.every((a) => a.text.length > 20));
  const inspection = pipelineInspection(chapter('10'));
  assert.equal(inspection.questions.length, 3);
  assert.match(inspection.questions[0], /What happened/);
  assert.equal(inspection.lookFor.length, 5);
  assert.match(inspection.lookFor[0], /Forgotten leads/);
});

test('the master benchmark table is grouped, keyed uniquely and leaves out the non-measure sections', () => {
  const groups = benchmarkGroups(chapter('11'));
  assert.deepEqual(groups.map((g) => g.group), ['Activity and contact', 'Setter output', 'Closer output', 'Conversation', 'Follow-up cadence', 'Time to ramp', 'Management rhythm']);
  const rows = groups.flatMap((g) => g.rows);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
  const show = rows.find((r) => r.key === 'setter-output.show-rate');
  assert.ok(show && /70%/.test(show.figure) && show.context === 'Setter');
  assert.ok(rows.every((r) => r.measure && r.figure));
  for (const key of ['setter-output.sets-per-close', 'setter-output.sets-per-week-fully-ramped', 'closer-output.referral-share-of-sales', 'activity-and-contact.booking-window']) {
    assert.ok(rows.some((r) => r.key === key), key);
  }
});

test('the funnel targets worksheet has ten stages, each with a source figure', () => {
  const rows = funnelWorksheet(chapter('01'));
  assert.equal(rows.length, 10);
  assert.match(rows[0].stage, /connect rate/i);
  assert.match(rows[4].stage, /^Show rate/);
  assert.match(rows[4].sourceFigure, /70%/);
  assert.match(rows[9].stage, /Referrals/);
});

test('ramp gate rows line up with the gate keys', () => {
  const setter = rampGateRows(chapter('09'), 'setter');
  assert.equal(setter.length, 3);
  assert.match(setter[0].gate, /^Gate 1/);
  assert.match(setter[1].sourceFigure, /60%/);
  assert.match(setter[2].gate, /Fully ramped/);
  const closer = rampGateRows(chapter('09'), 'closer');
  assert.equal(closer.length, 4);
  assert.match(closer[3].gate, /Inbound rotation/);
});
