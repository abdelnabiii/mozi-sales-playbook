import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFormToken, FORM_MAX_HOURS, FORM_MIN_SECONDS, signFormToken } from './form-token.ts';

const KEY = 'k'.repeat(64);
const t0 = Date.UTC(2026, 2, 10, 12, 0, 0);

test('a token from a page rendered a few seconds to a few hours ago is accepted', () => {
  const token = signFormToken(KEY, 'apply', t0);
  assert.equal(checkFormToken(KEY, 'apply', token, t0 + FORM_MIN_SECONDS * 1000), 'ok');
  assert.equal(checkFormToken(KEY, 'apply', token, t0 + 20 * 60_000), 'ok');
  assert.equal(checkFormToken(KEY, 'apply', token, t0 + FORM_MAX_HOURS * 3_600_000), 'ok');
});

test('a submission faster than a person can type is refused', () => {
  const token = signFormToken(KEY, 'apply', t0);
  assert.equal(checkFormToken(KEY, 'apply', token, t0), 'too_soon');
  assert.equal(checkFormToken(KEY, 'apply', token, t0 + FORM_MIN_SECONDS * 1000 - 1), 'too_soon');
});

test('a stale page is refused', () => {
  const token = signFormToken(KEY, 'apply', t0);
  assert.equal(checkFormToken(KEY, 'apply', token, t0 + FORM_MAX_HOURS * 3_600_000 + 1), 'expired');
});

test('a token dated in the future is refused', () => {
  assert.equal(checkFormToken(KEY, 'apply', signFormToken(KEY, 'apply', t0 + 60_000), t0), 'too_soon');
});

test('a missing, malformed, altered or foreign token is refused', () => {
  const token = signFormToken(KEY, 'apply', t0);
  const later = t0 + 60_000;
  assert.equal(checkFormToken(KEY, 'apply', '', later), 'invalid');
  assert.equal(checkFormToken(KEY, 'apply', 'not-a-token', later), 'invalid');
  assert.equal(checkFormToken(KEY, 'apply', `${token}x`, later), 'invalid');
  // The time changed without the key: the signature no longer matches.
  const [, signature] = token.split('.');
  assert.equal(checkFormToken(KEY, 'apply', `${(t0 + 30_000).toString(36)}.${signature}`, later), 'invalid');
  // Signed with another key, or for another form.
  assert.equal(checkFormToken(KEY, 'apply', signFormToken('other-key', 'apply', t0), later), 'invalid');
  assert.equal(checkFormToken(KEY, 'apply', signFormToken(KEY, 'survey', t0), later), 'invalid');
  assert.equal(checkFormToken('', 'apply', token, later), 'invalid');
  assert.equal(checkFormToken(KEY, 'apply', 'a'.repeat(300), later), 'invalid');
});
