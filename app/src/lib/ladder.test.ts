import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LADDER_PUBLIC_COLUMNS, standingAgainst } from './ladder.ts';

test('a lifetime count against a threshold', () => {
  assert.deepEqual(standingAgainst(null, 40), { reached: null, remaining: null });
  assert.deepEqual(standingAgainst(100, 40), { reached: false, remaining: 60 });
  assert.deepEqual(standingAgainst(100, 100), { reached: true, remaining: 0 });
});

test('the view for everyone never selects the pay change note', () => {
  assert.equal(LADDER_PUBLIC_COLUMNS.includes('pay'), false);
});
