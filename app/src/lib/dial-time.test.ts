import assert from 'node:assert/strict';
import { test } from 'node:test';
import { averageDialMinutes, dialHoursText, dialSuggestionMinutes, formatDialTime } from './dial-time.ts';

test('the suggestion is the summed call duration in whole minutes', () => {
  assert.equal(dialSuggestionMinutes(0), 0);
  assert.equal(dialSuggestionMinutes(null), 0);
  assert.equal(dialSuggestionMinutes(240 + 45 + 380), 11);
  assert.equal(dialSuggestionMinutes(29), 0);
  assert.equal(dialSuggestionMinutes(30), 1);
});

test('the average is per working day reported: a day with no figure is left out', () => {
  assert.deepEqual(averageDialMinutes([360, null, 300, undefined, 330]), { minutes: 330, days: 3 });
  assert.deepEqual(averageDialMinutes([]), { minutes: null, days: 0 });
  assert.deepEqual(averageDialMinutes([null, null]), { minutes: null, days: 0 });
  // A reported zero is a figure.
  assert.deepEqual(averageDialMinutes([0, 120]), { minutes: 60, days: 2 });
});

test('the promotion row takes hours with one decimal', () => {
  assert.equal(dialHoursText(360), '6');
  assert.equal(dialHoursText(345), '5.8');
  assert.equal(dialHoursText(null), '');
  assert.equal(formatDialTime(345), '5 h 45 min');
  assert.equal(formatDialTime(40), '40 min');
  assert.equal(formatDialTime(120), '2 h');
  assert.equal(formatDialTime(null), '–');
});
