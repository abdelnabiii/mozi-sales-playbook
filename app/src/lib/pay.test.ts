import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getChapterSource } from './content.ts';
import { payCalculatorContent, payPlanTemplate, ladderChecks, ladderRows } from './pay-content.ts';
import type { PlanInputs } from './pay.ts';
import {
  closerPay, fillTemplate, formatMoney, formatShare, parseAmount, parseRate, planResults, planTemplateValues, readCloser, readTiers, salesInTier,
  setterPay, tierPay, tierProblems,
} from './pay.ts';

const chapter08 = getChapterSource('08')?.markdown ?? '';
const content = payCalculatorContent(chapter08);
const close = (actual: number | null, expected: number, eps = 1e-6) => assert.ok(actual !== null && Math.abs(actual - expected) < eps, `${actual} should be ${expected}`);

test('parseAmount and parseRate read what is typed', () => {
  assert.equal(parseAmount('100,000'), 100000);
  assert.equal(parseAmount(' 9 '), 9);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('-3'), null);
  assert.equal(parseAmount('abc'), null);
  close(parseRate('6/9'), 2 / 3);
  close(parseRate('6 of 9'), 2 / 3);
  assert.equal(parseRate('50%'), 0.5);
  assert.equal(parseRate('50'), 0.5);
  assert.equal(parseRate('150'), null);
  assert.equal(parseRate('1/0'), null);
  assert.equal(parseRate(''), null);
});

test("the closer calculator reproduces the source's worked example", () => {
  const r = closerPay({ onTargetEarnings: 100000, fixedShare: 0.5, workingWeeks: 50, bookedCallsPerDay: 9, showRate: 6 / 9, closeRate: 2 / 6, workingDaysPerWeek: 6 });
  close(r.fixedPay, 50000);
  close(r.variablePerYear, 50000);
  close(r.variablePerWeek, 1000);
  close(r.attendedPerDay, 6);
  close(r.closesPerDay, 2);
  close(r.closesPerWeek, 12);
  close(r.ratePerSale, 1000 / 12);
  assert.equal(formatMoney(r.ratePerSale), '83.33');
  close(r.closesPerYear, 600);
  close(r.annualVariableCheck, 50000);
  assert.equal(r.annualCheck, true);
});

test("the closer illustration loaded from chapter 08 gives the playbook's own values", () => {
  assert.deepEqual(content.closerInputs.map((row) => row.cell), ['B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8']);
  assert.deepEqual(content.closerInputs.map((row) => row.illustration), ['100000', '50%', '50', '9', '6/9', '2/6', '6']);
  const raw = Object.fromEntries(content.closerInputs.map((row) => [row.field, row.illustration ?? '']));
  const r = closerPay(readCloser(raw));
  assert.equal(formatMoney(r.closesPerWeek), '12');
  assert.equal(formatMoney(r.ratePerSale), '83.33');
  assert.equal(r.annualCheck, true);
  // Labels and formulas are the playbook's.
  assert.equal(content.closerResults.length, 10);
  assert.equal(content.closerResults.find((row) => row.cell === 'B17')?.label, 'Rate per sale');
  assert.equal(content.closerResults.find((row) => row.cell === 'B17')?.formula, '=B13/B16');
});

test('a calculator with an input missing gives no result instead of a wrong one', () => {
  const r = closerPay({ onTargetEarnings: 100000, fixedShare: 0.5, workingWeeks: 50, bookedCallsPerDay: null, showRate: 0.5, closeRate: 0.5, workingDaysPerWeek: 5 });
  assert.equal(r.fixedPay, 50000);
  assert.equal(r.ratePerSale, null);
  assert.equal(r.annualCheck, null);
  assert.equal(closerPay({ onTargetEarnings: 100000, fixedShare: 0.5, workingWeeks: 50, bookedCallsPerDay: 9, showRate: 0, closeRate: 0.5, workingDaysPerWeek: 5 }).ratePerSale, null);
});

test('the setter calculator follows the same steps by month', () => {
  const r = setterPay({ onTargetEarnings: 60000, fixedShare: 0.5, appointmentsPerMonth: 40, showRate: 0.75, closeRate: 0.25 });
  close(r.fixedPay, 30000);
  close(r.variablePerMonth, 2500);
  close(r.attendedPerMonth, 30);
  close(r.closesPerMonth, 7.5);
  close(r.ratePerSale, 2500 / 7.5);
  close(r.appointmentsPerClose, 40 / 7.5);
  close(r.annualVariableCheck, 30000);
  assert.equal(r.annualCheck, true);
  // The playbook gives the setter no illustrative inputs, so none are offered.
  assert.deepEqual(content.setterInputs.map((row) => row.cell), ['E2', 'E3', 'E4', 'E5', 'E6']);
  assert.ok(content.setterInputs.every((row) => row.illustration === null));
  assert.equal(content.setterResults.length, 9);
});

test("the tier calculator reproduces the source's illustration: 4,250 and a blend of 85", () => {
  const tiers = [{ first: 1, last: 30, rate: 75 }, { first: 31, last: 40, rate: 95 }, { first: 41, last: 50, rate: 105 }];
  const r = tierPay({ tiers, sales: 50, flatRate: 1000 / 12, tolerance: 0.05 });
  assert.deepEqual(r.rows, [{ sales: 30, payout: 2250 }, { sales: 10, payout: 950 }, { sales: 10, payout: 1050 }]);
  assert.equal(r.total, 4250);
  assert.equal(r.blended, 85);
  assert.equal(formatShare(r.difference), '2%');
  assert.equal(r.withinTolerance, true);
  assert.equal(tierPay({ tiers, sales: 50, flatRate: 1000 / 12, tolerance: 0.01 }).withinTolerance, false);
  assert.equal(tierPay({ tiers, sales: 50, flatRate: 1000 / 12, tolerance: null }).withinTolerance, null);
  // A weaker month stays in the first tier.
  assert.equal(tierPay({ tiers, sales: 20, flatRate: null, tolerance: null }).total, 1500);
  assert.equal(salesInTier(tiers[1], 35), 5);
  assert.equal(salesInTier(tiers[2], 35), 0);
});

test('the tier illustration loaded from chapter 08 gives 4,250 and 85 at 50 sales', () => {
  assert.deepEqual(content.tierIllustration.slice(0, 3), [{ first: '1', last: '30', rate: '75' }, { first: '31', last: '40', rate: '95' }, { first: '41', last: '50', rate: '105' }]);
  // The fifth tier's rate is unclear in the source, so it is not loaded.
  assert.equal(content.tierIllustration.length, 4);
  assert.equal(content.tierIllustrationSales, '50');
  assert.equal(content.tierIllustrationFlatRate, '83.33');
  const r = tierPay(readTiers({ tiers: content.tierIllustration, tierSales: content.tierIllustrationSales ?? '', tierFlatRate: content.tierIllustrationFlatRate ?? '', tierTolerance: '' }));
  assert.equal(r.total, 4250);
  assert.equal(r.blended, 85);
  assert.equal(formatShare(r.difference), '2%');
  assert.ok(content.tierCells.F7 && content.tierCells.F8 && content.tierCells.H5 && content.tierCells.H6);
});

test('tier problems are named', () => {
  assert.deepEqual(tierProblems([{ first: 1, last: 30, rate: 75 }, { first: 31, last: 40, rate: 95 }]), []);
  assert.equal(tierProblems([{ first: 1, last: 30, rate: 75 }, { first: 35, last: 40, rate: 95 }]).length, 1);
  assert.equal(tierProblems([{ first: 10, last: 5, rate: 75 }]).length, 1);
  assert.equal(tierProblems([{ first: null, last: 5, rate: 75 }]).length, 1);
});

test('fillTemplate fills repeated placeholders in order and leaves the rest', () => {
  const out = fillTemplate('[AMOUNT] then [AMOUNT]; [DEFINITION, for example x]; [N1+1]; [REP NAME]; [RULE]', { AMOUNT: ['1', '2'], DEFINITION: ['paid'], 'N1+1': ['31'], RULE: [''] });
  assert.equal(out, '1 then 2; paid; 31; [REP NAME]; [RULE]');
});

test("a saved plan fills the playbook's one-page layout", () => {
  const template = payPlanTemplate(chapter08);
  assert.match(template, /^PAY PLAN: \[ROLE\] at \[COMPANY\]/);
  const inputs: PlanInputs = {
    kind: 'closer',
    closer: Object.fromEntries(content.closerInputs.map((row) => [row.field, row.illustration ?? ''])) as PlanInputs['closer'],
    setter: { onTargetEarnings: '', fixedShare: '', appointmentsPerMonth: '', showRate: '', closeRate: '' },
    tiers: content.tierIllustration,
    tierSales: '50', tierFlatRate: '83.33', tierTolerance: '5',
    text: { role: '', effectiveFrom: '1 Jan', fixedFrequency: 'monthly', variableFrequency: 'weekly', closedSaleMeans: '', period: '', selfGeneratedRate: '', cancellations: '', nextReview: '', managerName: '' },
  };
  const filled = fillTemplate(template, planTemplateValues(inputs, planResults(inputs), 'Acme'));
  assert.match(filled, /PAY PLAN: Closer at Acme/);
  assert.match(filled, /100,000 per year for a rep who meets target/);
  assert.match(filled, /50,000 per year, paid monthly/);
  assert.match(filled, /83\.33 for each closed sale\./);
  assert.match(filled, /based on 12 closed sales per week/);
  assert.match(filled, /Sales 1 to 30 in the period:\s+75 each/);
  assert.match(filled, /Sales 31 to 40:\s+95 each/);
  assert.match(filled, /Sales above 40:\s+105 each/);
  // Nothing was given for these, so the placeholders stay visible.
  assert.match(filled, /\[RULE\]/);
  assert.match(filled, /\[DEFINITION, for example first payment received\]/);
});

test('the ladder and its checks are read from chapter 08', () => {
  const rows = ladderRows(chapter08);
  assert.deepEqual(rows.map((row) => row.title), ['Junior setter', 'Setter', 'Senior setter', 'Junior closer', 'Closer', 'Senior closer']);
  assert.equal(ladderChecks(chapter08).length, 8);
  assert.ok(ladderChecks(chapter08).every((check) => check.endsWith('?')));
});
