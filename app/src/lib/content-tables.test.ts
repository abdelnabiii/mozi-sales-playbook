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

// ---------- stage 3: hiring and training ----------

test('the three matches and their weighting come from chapter 07', async () => {
  const { matchRows } = await import('./content-tables.ts');
  const rows = matchRows(chapter('07'));
  assert.deepEqual(rows.map((row) => row.match), ['Buyer', 'Process', 'Product', 'Plus one']);
  assert.match(rows[0].weight, /^Highest/);
});

test('the skills scorecard has seven criteria, without the total row, and three fail criteria', async () => {
  const { skillsScorecard, skillsFailCriteria } = await import('./content-tables.ts');
  const criteria = skillsScorecard(chapter('07'));
  assert.deepEqual(criteria.map((c) => c.criterion), ['Punctuality', 'Preparation', 'Script knowledge', 'Speed of applying corrections', 'Reaction to correction', 'Follow-up before and after', 'Closing question']);
  assert.equal(new Set(criteria.map((c) => c.key)).size, 7);
  assert.ok(criteria.every((c) => c.observe.length > 10));
  const fails = skillsFailCriteria(chapter('07'));
  assert.deepEqual(fails.map((f) => f.title), ['Slow to learn', 'Ego flares when corrected', 'Late or unprepared']);
  assert.ok(fails.every((f) => f.text.length > 5));
});

test('the six culture questions and the offer checklist come from chapter 07', async () => {
  const { cultureQuestions, offerChecklist } = await import('./content-tables.ts');
  const questions = cultureQuestions(chapter('07'));
  assert.equal(questions.length, 6);
  assert.equal(questions[0].question, 'Why this company?');
  assert.deepEqual(questions.map((q) => q.no), ['1', '2', '3', '4', '5', '6']);
  const items = offerChecklist(chapter('07'));
  assert.deepEqual(items.map((i) => i.item), ['Offer terms', 'Company video', 'Start date', 'Relocation', 'Handbook', 'Script', 'Pre-work', 'Next step', 'Day-one check']);
  assert.equal(new Set(items.map((i) => i.key)).size, 9);
});

test('candidate sources, the page outline and the group-call benchmark come from chapter 07', async () => {
  const { applicationPageOutline, candidateSources, groupCallBenchmark } = await import('./content-tables.ts');
  const { SOURCE_KEYS } = await import('./hiring.ts');
  const sources = candidateSources(chapter('07'));
  assert.equal(sources.length, SOURCE_KEYS.length);
  assert.equal(sources[0].source, 'Employee referrals');
  assert.equal(sources[7].source, 'Direct outreach');
  const outline = applicationPageOutline(chapter('07'));
  assert.equal(outline.length, 12);
  for (const name of ['Sales team vision', 'Who this is for', 'What we expect from you', 'Location', 'Pay and commission structure']) assert.ok(outline.some((row) => row.section === name), name);
  assert.match(groupCallBenchmark(chapter('07')) ?? '', /^\*\*Benchmark\.\*\* One or two people should leave the call/);
});

test('the bootcamp agenda: days 0 to 7 from the source, days 8 to 14 marked constructed', async () => {
  const { bootcampAgenda, bootcampOneToOnes, closerBootcampPeriods, sourceDailyReadings } = await import('./content-tables.ts');
  assert.equal(sourceDailyReadings(chapter('09')), 25);
  const days = bootcampAgenda(chapter('09'));
  assert.deepEqual(days.map((d) => d.day), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  assert.ok(days.filter((d) => d.day <= 7).every((d) => !d.constructed));
  assert.ok(days.filter((d) => d.day >= 8).every((d) => d.constructed));
  assert.equal(days[7].focus, 'Script test');
  assert.match(days[8].focus, /^Survey/);
  assert.deepEqual(bootcampOneToOnes(chapter('09')).map((m) => m.meeting), ['Start of day', 'Middle of day', 'End of day']);
  assert.equal(closerBootcampPeriods(chapter('09')).length, 3);
});

test('the graduation test has four criteria and eight lines to mark', async () => {
  const { graduationTest } = await import('./content-tables.ts');
  const test_ = graduationTest(chapter('09'));
  assert.deepEqual(test_.criteria.map((c) => c.title), ['Script adherence', 'Tone', 'Recap', 'Five most common objections']);
  assert.deepEqual(test_.criteria.map((c) => c.lines.length), [1, 1, 1, 5]);
  assert.deepEqual(test_.lineKeys, ['c1', 'c2', 'c3', 'c4-1', 'c4-2', 'c4-3', 'c4-4', 'c4-5']);
  assert.equal(test_.criteria[3].lines[0].label, 'Objection 1');
  assert.match(test_.criteria[0].detail, /^Every section delivered in order/);
  assert.match(test_.rule, /^PASS only if every line above is marked PASS/);
});

test('the survey questions and the three groups come from chapter 09', async () => {
  const { surveyBucketRows, surveyQuestions } = await import('./content-tables.ts');
  const questions = surveyQuestions(chapter('09'));
  assert.deepEqual(questions.map((q) => q.group), ['Start', 'Start', 'Stop', 'Continue', 'Continue']);
  assert.deepEqual(surveyBucketRows(chapter('09')).map((b) => b.group), ['Pattern', 'Single case', 'Praise']);
});

test('promotion criteria and the coaching plan template come from chapter 09', async () => {
  const { coachingTemplate, promotionCriteria } = await import('./content-tables.ts');
  const criteria = promotionCriteria(chapter('09'));
  assert.equal(criteria.length, 6);
  assert.deepEqual(criteria.map((c) => c.needsThreshold), [true, true, true, true, false, false]);
  assert.equal(criteria[0].criterion, 'Dial time per day');
  const plan = coachingTemplate(chapter('09'));
  assert.deepEqual(plan.targetRows.map((r) => r.label), ['Connects', 'Conversations', 'Sets', 'Show rate', 'Closes from sets']);
  assert.equal(plan.outcomes.length, 3);
  assert.match(plan.outcomes[0], /^Targets met: plan closed/);
  assert.match(plan.outcomes[1], /extended to$/);
  assert.match(plan.behaviourLabel, /^THE ONE BEHAVIOUR TO CHANGE/);
  assert.match(plan.repCommitment, /^script readings per day/);
  assert.match(plan.managerCommitment, /written feedback the same day$/);
});
