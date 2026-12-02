import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getChapterSource } from './content.ts';
import { hiringBudgetIllustration } from './content-tables.ts';
import { hiringBudget, HIRING_BUDGET_DIVISOR } from './hiring-budget.ts';
import { parseAmount, parseRate } from './pay.ts';

test("the hiring budget reproduces the source's illustration", () => {
  const r = hiringBudget({ grossProfitPerRep: 250000, productiveShare: 0.5 });
  assert.equal(r.expectedFirstYearGrossProfit, 125000);
  assert.equal(Math.round(r.ceiling ?? 0), 41667);
  assert.equal(HIRING_BUDGET_DIVISOR, 3);
});

test('the illustration is read from chapter 07, not typed into the app', () => {
  const illustration = hiringBudgetIllustration(getChapterSource('07')?.markdown ?? '');
  assert.deepEqual(illustration, { grossProfitPerRep: '250000', productiveShare: '50%' });
  const r = hiringBudget({ grossProfitPerRep: parseAmount(illustration?.grossProfitPerRep), productiveShare: parseRate(illustration?.productiveShare) });
  assert.equal(Math.round(r.ceiling ?? 0), 41667);
});

test('missing or impossible inputs give no result', () => {
  assert.deepEqual(hiringBudget({ grossProfitPerRep: null, productiveShare: 0.5 }), { expectedFirstYearGrossProfit: null, ceiling: null });
  assert.deepEqual(hiringBudget({ grossProfitPerRep: 100, productiveShare: 1.5 }), { expectedFirstYearGrossProfit: null, ceiling: null });
  assert.equal(hiringBudget({ grossProfitPerRep: 300, productiveShare: 1 }).ceiling, 100);
});
