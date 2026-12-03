// Authentication and access checks. Server-only.
// Every page and every Server Action starts with requireUser() or requireRole(...).
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { forbidden, redirect } from 'next/navigation';
import bcrypt from 'bcryptjs';
import { query, queryOne } from './db.ts';
import type { Role } from './roles.ts';
import { LOGIN_LIMITS, loginAllowed } from './rate-limits.ts';
import { hasRole, normaliseRoles } from './roles.ts';

export const SESSION_COOKIE = 'sid';
export const PASSWORD_MIN_LENGTH = 10;
const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;
/** A password reset link from top management is valid for this long. */
export const RESET_HOURS = 24;
const BCRYPT_COST = 12;
// Compared against when the email is unknown, so both paths take the same time.
const DUMMY_HASH = bcrypt.hashSync('no-such-user-placeholder', BCRYPT_COST);

export type SessionUser = {
  id: number;
  email: string;
  name: string;
  roles: Role[];
  managerId: number | null;
};

/**
 * Only a hash of a session, invite or reset token is stored. Tokens are 32 random bytes, so a plain
 * SHA-256 is sufficient. If SESSION_SECRET is set (16 characters or more) the hash is keyed with it;
 * changing or adding the secret later signs everyone out and voids open invite and reset links.
 */
export function hashToken(token: string): string {
  const key = process.env.SESSION_SECRET;
  if (key && key.length >= 16) return createHmac('sha256', key).update(token).digest('hex');
  return createHash('sha256').update(token).digest('hex');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

// ---------- sessions ----------

export async function createSession(userId: number): Promise<void> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await query('insert into sessions (user_id, token_hash, expires_at) values ($1, $2, $3)', [
    userId,
    hashToken(token),
    expires,
  ]);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await query('delete from sessions where token_hash = $1', [hashToken(token)]);
  store.delete(SESSION_COOKIE);
}

type UserRow = { id: number; email: string; name: string; roles: string[]; manager_id: number | null };

/** The signed-in user, or null. Looked up once per request. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await queryOne<UserRow>(
    `select u.id, u.email, u.name, u.roles, u.manager_id
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and u.active`,
    [hashToken(token)],
  );
  if (!row) return null;
  return { id: row.id, email: row.email, name: row.name, roles: normaliseRoles(row.roles), managerId: row.manager_id };
});

/** The signed-in user; sends anyone else to /login. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect('/login');
  return user;
}

/** The signed-in user, who must hold at least one of the roles; otherwise the 403 page. */
export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasRole(user, ...roles)) forbidden();
  return user;
}

// ---------- sign-in ----------

export type LoginResult = { ok: true } | { ok: false; reason: 'invalid' | 'rate_limited' };

/**
 * Check the password and start a session. The result never says whether the
 * email exists: an unknown email, a wrong password and a deactivated user all
 * give 'invalid', and the limit applies to any email, known or not.
 *
 * The limit counts failures per email and client address (`addressHash`, a keyed hash of the
 * address), so someone who knows an email can lock out only their own address: a correct password
 * from an address with no failures still signs in. A higher ceiling per email across every
 * address slows an attack spread over many addresses. The rule is loginAllowed() in rate-limits.ts.
 */
export async function login(emailInput: string, password: string, addressHash: string): Promise<LoginResult> {
  const email = normaliseEmail(emailInput);

  const recent = await queryOne<{ from_address: number; for_email: number }>(
    `select
       (select count(*)::int from login_attempts
         where email = $1 and ip_hash = $3 and not succeeded and at > now() - make_interval(mins => $2)
           and at > coalesce((select max(at) from login_attempts where email = $1 and ip_hash = $3 and succeeded), '-infinity')) as from_address,
       (select count(*)::int from login_attempts
         where email = $1 and not succeeded and at > now() - make_interval(mins => $2)
           and at > coalesce((select max(at) from login_attempts where email = $1 and succeeded), '-infinity')) as for_email`,
    [email, LOGIN_LIMITS.windowMinutes, addressHash],
  );
  if (!loginAllowed({ fromAddress: recent?.from_address ?? 0, forEmail: recent?.for_email ?? 0 })) return { ok: false, reason: 'rate_limited' };

  const user = await queryOne<{ id: number; password_hash: string; active: boolean }>(
    'select id, password_hash, active from users where email = $1',
    [email],
  );
  const matches = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  const ok = Boolean(user && user.active && matches);

  await query('insert into login_attempts (email, succeeded, ip_hash) values ($1, $2, $3)', [email, ok, addressHash]);
  if (!ok || !user) return { ok: false, reason: 'invalid' };

  // Housekeeping: old attempts and expired sessions.
  await query(`delete from login_attempts where at < now() - interval '1 day'`);
  await query('delete from sessions where expires_at < now()');

  await createSession(user.id);
  return { ok: true };
}

// ---------- passwords ----------

/** Does this password match the user's current one? */
export async function checkPassword(userId: number, password: string): Promise<boolean> {
  const row = await queryOne<{ password_hash: string }>('select password_hash from users where id = $1 and active', [userId]);
  return bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH).then((matches) => Boolean(row) && matches);
}
