import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientAddress, INTAKE_LIMIT_DEFAULTS, intakeDecision, LOGIN_LIMITS, loginAllowed, parseIntakeLimits, UNKNOWN_ADDRESS } from './rate-limits.ts';

test('the client address is the first one in x-forwarded-for, or a constant', () => {
  assert.equal(clientAddress('203.0.113.7, 10.0.0.1, 10.0.0.2'), '203.0.113.7');
  assert.equal(clientAddress(' 2001:db8::1 '), '2001:db8::1');
  assert.equal(clientAddress(null), UNKNOWN_ADDRESS);
  assert.equal(clientAddress(''), UNKNOWN_ADDRESS);
  assert.equal(clientAddress(' , 10.0.0.1'), UNKNOWN_ADDRESS);
  assert.equal(clientAddress('x'.repeat(500)).length, 100);
});

test('an address is locked out after its own failures for an email', () => {
  assert.equal(loginAllowed({ fromAddress: LOGIN_LIMITS.perEmailAndAddress - 1, forEmail: LOGIN_LIMITS.perEmailAndAddress - 1 }), true);
  assert.equal(loginAllowed({ fromAddress: LOGIN_LIMITS.perEmailAndAddress, forEmail: LOGIN_LIMITS.perEmailAndAddress }), false);
});

test('another address is not locked out by those failures: a correct password from it still works', () => {
  // The attacker's address has used up its attempts; the person signing in from elsewhere has none.
  assert.equal(loginAllowed({ fromAddress: 0, forEmail: LOGIN_LIMITS.perEmailAndAddress }), true);
  assert.equal(loginAllowed({ fromAddress: 0, forEmail: LOGIN_LIMITS.perEmail - 1 }), true);
});

test('the ceiling across every address still slows a distributed attack', () => {
  assert.ok(LOGIN_LIMITS.perEmail > LOGIN_LIMITS.perEmailAndAddress);
  assert.equal(loginAllowed({ fromAddress: 0, forEmail: LOGIN_LIMITS.perEmail }), false);
  assert.equal(loginAllowed({ fromAddress: 1, forEmail: LOGIN_LIMITS.perEmail + 10 }), false);
});

test('intake limits come from settings, with the app defaults when empty or malformed', () => {
  assert.deepEqual(parseIntakeLimits({}), { perMinute: INTAKE_LIMIT_DEFAULTS.perMinute, perHour: INTAKE_LIMIT_DEFAULTS.perHour, perMinuteIsDefault: true, perHourIsDefault: true });
  assert.deepEqual(parseIntakeLimits({ 'intake.limit_per_minute': '3', 'intake.limit_per_hour': ' 40 ' }), { perMinute: 3, perHour: 40, perMinuteIsDefault: false, perHourIsDefault: false });
  const odd = parseIntakeLimits({ 'intake.limit_per_minute': '0', 'intake.limit_per_hour': 'many' });
  assert.equal(odd.perMinute, INTAKE_LIMIT_DEFAULTS.perMinute);
  assert.equal(odd.perHourIsDefault, true);
});

test('an intake call is allowed under both limits and refused at either, with the wait in seconds', () => {
  const now = new Date('2026-03-10T12:00:00Z');
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);
  const limits = { perMinute: 3, perHour: 10 };
  assert.deepEqual(intakeDecision({ minute: { count: 2, oldest: ago(30) }, hour: { count: 9, oldest: ago(3000) }, limits, now }), { allowed: true });
  // The minute limit: the oldest call in the last minute was 45 seconds ago, so 15 seconds to wait.
  assert.deepEqual(intakeDecision({ minute: { count: 3, oldest: ago(45) }, hour: { count: 5, oldest: ago(3000) }, limits, now }), { allowed: false, retryAfterSeconds: 15 });
  // The hour limit: the longer wait wins when both are reached.
  assert.deepEqual(intakeDecision({ minute: { count: 3, oldest: ago(45) }, hour: { count: 10, oldest: ago(3000) }, limits, now }), { allowed: false, retryAfterSeconds: 600 });
  // Never less than one second.
  assert.deepEqual(intakeDecision({ minute: { count: 3, oldest: ago(60) }, hour: { count: 0, oldest: null }, limits, now }), { allowed: false, retryAfterSeconds: 1 });
});
