// The signed, time-stamped token on the public application form. The page renders it; the action
// checks it, so a submission has to come from a page rendered a few seconds to a few hours earlier.
// No third-party service: an HMAC with a key that never leaves the server. Pure.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** The app's own figures: a person needs longer than this to fill the form, and a page left open this long is stale. */
export const FORM_MIN_SECONDS = 3;
export const FORM_MAX_HOURS = 4;

export type FormTokenCheck = 'ok' | 'too_soon' | 'expired' | 'invalid';

const mac = (key: string, form: string, issued: string) => createHmac('sha256', key).update(`${form}:${issued}`).digest('hex');

/** `<issued at, base 36>.<hmac>`: the time the page was rendered, signed for one named form. */
export function signFormToken(key: string, form: string, now: number = Date.now()): string {
  const issued = Math.floor(now).toString(36);
  return `${issued}.${mac(key, form, issued)}`;
}

export function checkFormToken(key: string, form: string, token: string, now: number = Date.now()): FormTokenCheck {
  if (key === '' || typeof token !== 'string' || token.length > 200) return 'invalid';
  const match = /^([0-9a-z]{1,12})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return 'invalid';
  const expected = Buffer.from(mac(key, form, match[1]), 'hex');
  const given = Buffer.from(match[2], 'hex');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'invalid';
  const age = now - Number.parseInt(match[1], 36);
  if (!Number.isFinite(age)) return 'invalid';
  if (age < FORM_MIN_SECONDS * 1000) return 'too_soon';
  if (age > FORM_MAX_HOURS * 3_600_000) return 'expired';
  return 'ok';
}
