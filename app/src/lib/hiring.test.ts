import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TransitionState } from './hiring.ts';
import { canHire, canMarkReady, canReissueInvite, canMove, cleanSkillScores, conversion, isHttpUrl, isOpen, matchSummary, nextStage, skillsResult, withinApplyLimits } from './hiring.ts';

const manager = { roles: ['manager'] };
const exec = { roles: ['exec'] };
const rep = { roles: ['setter'] };
const state = (over: Partial<TransitionState>): TransitionState => ({ stage: 'applied', hasVideo: true, hasSkillsScorecard: false, hasCultureForm: false, ...over });

test('stages run in the order of the recruiting funnel', () => {
  assert.equal(nextStage('applied'), 'group_call');
  assert.equal(nextStage('group_call'), 'skills_call');
  assert.equal(nextStage('skills_call'), 'culture_call');
  assert.equal(nextStage('culture_call'), 'offer');
  assert.equal(nextStage('offer'), 'hired');
  assert.equal(nextStage('hired'), null);
  assert.equal(nextStage('rejected'), null);
  assert.equal(isOpen('offer'), true);
  assert.equal(isOpen('hired'), false);
  assert.equal(isOpen('withdrawn'), false);
});

test('an applicant moves one stage at a time, and only a manager or top management moves them', () => {
  assert.deepEqual(canMove(manager, state({}), 'group_call'), { ok: true });
  assert.equal(canMove(manager, state({}), 'skills_call').ok, false);
  assert.equal(canMove(manager, state({ stage: 'group_call' }), 'applied').ok, false);
  assert.equal(canMove(rep, state({}), 'group_call').ok, false);
  assert.equal(canMove(rep, state({}), 'rejected').ok, false);
});

test("each stage's record is needed before the applicant leaves it", () => {
  assert.equal(canMove(manager, state({ hasVideo: false }), 'group_call').ok, false);
  assert.equal(canMove(manager, state({ stage: 'skills_call' }), 'culture_call').ok, false);
  assert.equal(canMove(manager, state({ stage: 'skills_call', hasSkillsScorecard: true }), 'culture_call').ok, true);
  assert.equal(canMove(manager, state({ stage: 'culture_call', hasSkillsScorecard: true }), 'offer').ok, false);
  assert.equal(canMove(manager, state({ stage: 'culture_call', hasCultureForm: true }), 'offer').ok, true);
});

test('an open application can be rejected or withdrawn at any stage; a closed one cannot move', () => {
  for (const stage of ['applied', 'group_call', 'skills_call', 'culture_call', 'offer'] as const) {
    assert.equal(canMove(manager, state({ stage, hasVideo: false }), 'rejected').ok, true);
    assert.equal(canMove(exec, state({ stage }), 'withdrawn').ok, true);
  }
  for (const stage of ['hired', 'rejected', 'withdrawn'] as const) {
    assert.equal(canMove(exec, state({ stage }), 'rejected').ok, false);
    assert.equal(canMove(exec, state({ stage }), 'group_call').ok, false);
  }
});

test('only top management hires, from the offer stage; a manager marks ready', () => {
  assert.equal(canHire(exec, 'offer').ok, true);
  assert.equal(canHire(manager, 'offer').ok, false);
  assert.equal(canHire(exec, 'culture_call').ok, false);
  assert.equal(canMove(manager, state({ stage: 'offer' }), 'hired').ok, false);
  assert.equal(canMove(exec, state({ stage: 'offer' }), 'hired').ok, true);
  assert.equal(canMarkReady(manager, 'offer').ok, true);
  assert.equal(canMarkReady(manager, 'skills_call').ok, false);
  assert.equal(canMarkReady(rep, 'offer').ok, false);
});

test('the three matches: at least two of three, plus the year', () => {
  assert.equal(matchSummary({ buyer: 'yes', process: 'yes', product: 'no', years: 2 }, 1).meetsRule, true);
  assert.equal(matchSummary({ buyer: 'no', process: 'yes', product: 'yes', years: 1 }, 1).meetsRule, true);
  assert.equal(matchSummary({ buyer: 'no', process: 'yes', product: 'yes', years: 1 }, 1).buyerMatched, false);
  assert.equal(matchSummary({ buyer: 'yes', process: 'no', product: 'no', years: 5 }, 1).meetsRule, false);
  assert.equal(matchSummary({ buyer: 'yes', process: 'yes', product: 'yes', years: 0.5 }, 1).meetsRule, false);
  // Not yet checked: no verdict either way.
  assert.equal(matchSummary({ buyer: 'yes', process: 'unknown', product: 'unknown', years: 3 }, 1).meetsRule, null);
  assert.equal(matchSummary({ buyer: 'yes', process: 'yes', product: 'unknown', years: null }, 1).meetsRule, null);
  assert.equal(matchSummary({ buyer: 'yes', process: 'yes', product: 'yes', years: 3 }, 1).matched, 3);
});

test('the skills scorecard totals the scores and gives no verdict until a pass mark is set', () => {
  const keys = ['a', 'b', 'c'];
  assert.deepEqual(cleanSkillScores(keys, { a: '5', b: '0', c: '3.5', d: '4' }), { a: 5 });
  assert.deepEqual(cleanSkillScores(keys, { a: '1', b: 5, c: '' }), { a: 1, b: 5 });
  const full = { a: 5, b: 4, c: 3 };
  assert.deepEqual(skillsResult(keys, full, [], null), { total: 12, scored: 3, of: 3, max: 15, verdict: null });
  assert.equal(skillsResult(keys, full, ['late'], null).verdict, null);
  assert.equal(skillsResult(keys, full, [], 12).verdict, 'pass');
  assert.equal(skillsResult(keys, full, [], 13).verdict, 'fail');
  assert.equal(skillsResult(keys, full, ['late'], 5).verdict, 'fail');
  assert.equal(skillsResult(keys, { a: 5 }, [], 3).verdict, 'incomplete');
});

test('conversion between stages', () => {
  assert.equal(conversion(10, 4), 0.4);
  assert.equal(conversion(0, 0), null);
});

test('the public form allows one application per email and a few per address in the window', () => {
  assert.equal(withinApplyLimits({ fromEmail: 0, fromIp: 0 }), true);
  assert.equal(withinApplyLimits({ fromEmail: 1, fromIp: 1 }), false);
  assert.equal(withinApplyLimits({ fromEmail: 0, fromIp: 4 }), true);
  assert.equal(withinApplyLimits({ fromEmail: 0, fromIp: 5 }), false);
});

test('links must be http or https', () => {
  assert.equal(isHttpUrl('https://example.test/video'), true);
  assert.equal(isHttpUrl('javascript:alert(1)'), false);
  assert.equal(isHttpUrl('https://x y'), false);
  assert.equal(isHttpUrl('ftp://example.test'), false);
});

test('a fresh invite link can be issued only for a hired applicant with no account yet, by top management', () => {
  assert.equal(canReissueInvite(exec, 'hired', false).ok, true);
  assert.equal(canReissueInvite(exec, 'hired', true).ok, false);
  assert.equal(canReissueInvite(exec, 'offer', false).ok, false);
  assert.equal(canReissueInvite(manager, 'hired', false).ok, false);
});
