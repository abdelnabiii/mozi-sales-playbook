import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootcampDay, graduationPassed, meetsThreshold, promotionEligible, quarterMonths, quarterOf, recentQuarters } from './training.ts';

test('the bootcamp day counts from the start date as day 1, with day 0 the weekend before', () => {
  assert.equal(bootcampDay('2026-12-07', '2026-12-07'), 1);
  assert.equal(bootcampDay('2026-12-07', '2026-12-14'), 8);
  assert.equal(bootcampDay('2026-12-07', '2026-12-20'), 14);
  assert.equal(bootcampDay('2026-12-07', '2026-12-21'), null);
  assert.equal(bootcampDay('2026-12-07', '2026-12-06'), 0);
  assert.equal(bootcampDay('2026-12-07', '2026-12-05'), 0);
  assert.equal(bootcampDay('2026-12-07', '2026-12-04'), null);
});

test('the graduation test passes only when every line is a pass', () => {
  const keys = ['c1', 'c2', 'c4-1'];
  assert.equal(graduationPassed(keys, { c1: 'pass', c2: 'pass', 'c4-1': 'pass' }), true);
  assert.equal(graduationPassed(keys, { c1: 'pass', c2: 'fail', 'c4-1': 'pass' }), false);
  assert.equal(graduationPassed(keys, { c1: 'pass', c2: 'pass' }), false);
  assert.equal(graduationPassed([], {}), false);
});

test('promotion: eligible only when every box is ticked', () => {
  const keys = ['a', 'b'];
  const row = (met: boolean) => ({ m1: '', m2: '', m3: '', met });
  const values = (met: boolean[]) => met.map((m, i) => ({ name: `v${i}`, example: 'seen', met: m }));
  assert.equal(promotionEligible(keys, { criteria: { a: row(true), b: row(true) }, values: values([true, true, true]) }), true);
  assert.equal(promotionEligible(keys, { criteria: { a: row(true), b: row(false) }, values: values([true, true, true]) }), false);
  assert.equal(promotionEligible(keys, { criteria: { a: row(true) }, values: values([true, true, true]) }), false);
  assert.equal(promotionEligible(keys, { criteria: { a: row(true), b: row(true) }, values: values([true, true, false]) }), false);
  assert.equal(promotionEligible(keys, { criteria: { a: row(true), b: row(true) }, values: values([true, true]) }), false);
  assert.equal(promotionEligible([], { criteria: {}, values: values([true, true, true]) }), false);
});

test('quarters', () => {
  assert.equal(quarterOf('2026-12-02'), '2026-Q4');
  assert.equal(quarterOf('2026-01-31'), '2026-Q1');
  assert.deepEqual(quarterMonths('2026-Q4'), ['2026-10', '2026-11', '2026-12']);
  assert.equal(quarterMonths('2026-Q5'), null);
  assert.deepEqual(recentQuarters('2026-02-10', 3), ['2026-Q1', '2025-Q4', '2025-Q3']);
});

test('a typed figure is compared with a threshold only when both are there', () => {
  assert.equal(meetsThreshold('72%', 70), true);
  assert.equal(meetsThreshold('6.5', 7), false);
  assert.equal(meetsThreshold('', 7), null);
  assert.equal(meetsThreshold('n/a', 7), null);
  assert.equal(meetsThreshold('8', null), null);
});
