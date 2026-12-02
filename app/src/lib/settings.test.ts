import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseBool,
  parseCadence,
  parseCount,
  parseIntList,
  parsePlaceholders,
  parseTimezone,
  SETTING_DEFAULTS,
} from './settings.ts';
import { dayKey, formatDate, formatDateTime, isValidTimeZone } from './time.ts';

test('parseIntList', () => {
  assert.deepEqual(parseIntList('3,2,1,1'), [3, 2, 1, 1]);
  assert.deepEqual(parseIntList(' 3 , 2 '), [3, 2]);
  assert.deepEqual(parseIntList(''), []);
  assert.equal(parseIntList('3,x'), null);
  assert.equal(parseIntList('3,,1'), null);
  assert.equal(parseIntList('-1'), null);
  assert.equal(parseIntList('1.5'), null);
  assert.equal(parseIntList(undefined), null);
});

test('parseBool and parseCount fall back on missing or malformed text', () => {
  assert.equal(parseBool('true', false), true);
  assert.equal(parseBool('FALSE', true), false);
  assert.equal(parseBool('maybe', true), true);
  assert.equal(parseBool(undefined, false), false);
  assert.equal(parseCount('180', 1), 180);
  assert.equal(parseCount(' 4 ', 1), 4);
  assert.equal(parseCount('0', 9), 0);
  assert.equal(parseCount('four', 4), 4);
  assert.equal(parseCount('-3', 4), 4);
  assert.equal(parseCount(undefined, 60), 60);
});

test('the default cadence is 7 calls over 4 days, text on opt-in, email and text on days 1 and 3', () => {
  const raw = Object.fromEntries(Object.entries(SETTING_DEFAULTS).map(([k, v]) => [k, v.value]));
  assert.deepEqual(parseCadence(raw), {
    callsPerDay: [3, 2, 1, 1],
    textOnOptIn: true,
    emailDays: [1, 3],
    textDays: [1, 3],
    totalCalls: 7,
    days: 4,
  });
});

test('parseCadence reads custom values and drops days outside the cadence', () => {
  const cadence = parseCadence({
    'cadence.calls_per_day': '2,2',
    'cadence.text_on_opt_in': 'false',
    'cadence.email_days': '2,1,1,5',
    'cadence.text_days': '',
  });
  assert.deepEqual(cadence, {
    callsPerDay: [2, 2],
    textOnOptIn: false,
    emailDays: [1, 2],
    textDays: [],
    totalCalls: 4,
    days: 2,
  });
});

test('parseCadence falls back to the defaults when settings are missing or malformed', () => {
  assert.deepEqual(parseCadence({}).callsPerDay, [3, 2, 1, 1]);
  const broken = parseCadence({ 'cadence.calls_per_day': 'lots', 'cadence.email_days': 'x' });
  assert.deepEqual(broken.callsPerDay, [3, 2, 1, 1]);
  assert.deepEqual(broken.emailDays, [1, 3]);
});

test('parsePlaceholders returns every team placeholder, trimmed, empty when unset', () => {
  const values = parsePlaceholders({ 'placeholder.PRODUCT': ' Widgets ', 'placeholder.DELIVERY LEAD': 'Ops', other: 'x' });
  assert.equal(values.PRODUCT, 'Widgets');
  assert.equal(values['DELIVERY LEAD'], 'Ops');
  assert.equal(values.COMPANY, '');
  assert.equal(Object.keys(values).length, 7);
});

test('time zones: validation, fallback and formatting in the team zone', () => {
  assert.ok(isValidTimeZone('Europe/London'));
  assert.equal(isValidTimeZone('Mars/Olympus'), false);
  assert.equal(parseTimezone('Europe/London'), 'Europe/London');
  assert.equal(parseTimezone('nonsense'), 'UTC');
  assert.equal(parseTimezone(undefined), 'UTC');
  const instant = '2026-12-02T23:30:00Z';
  assert.equal(formatDateTime(instant, 'UTC'), '2 Dec 2026, 23:30');
  assert.equal(formatDate(instant, 'Asia/Tokyo'), '3 Dec 2026');
  assert.equal(dayKey(instant, 'UTC'), '2026-12-02');
  assert.equal(dayKey(instant, 'Asia/Tokyo'), '2026-12-03');
});
