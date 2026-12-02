// Creating an invite: used by Admin, Users and by the hiring pipeline's "hire" step. Server-only.
// The caller checks the role (top management) and validates the shape of the input.
import type { PoolClient } from 'pg';
import { hashToken, INVITE_DAYS, newToken } from './auth.ts';
import { queryOne, withTransaction } from './db.ts';
import type { Role } from './roles.ts';

export type InviteInput = { email: string; name: string; roles: readonly Role[]; managerId: number | null; createdBy: number };
export type InviteResult =
  | { ok: true; token: string; inviteId: number; expiresInDays: number }
  | { ok: false; field: 'email' | 'managerId'; message: string };

/** A manager must be an active user who is a manager or top management. */
export async function isValidManager(managerId: number): Promise<boolean> {
  const row = await queryOne(`select 1 from users where id = $1 and active and roles && array['manager', 'exec']::text[]`, [managerId]);
  return row !== null;
}

/**
 * Store an invite and return its raw token, which exists only in the link the caller builds.
 * A new invite replaces any earlier unused one for the same email. `within` runs in the same
 * transaction, for a caller that must record the invite's id elsewhere.
 */
export async function createInvite(input: InviteInput, within?: (client: PoolClient, inviteId: number) => Promise<void>): Promise<InviteResult> {
  if (await queryOne('select 1 from users where email = $1', [input.email])) {
    return { ok: false, field: 'email', message: 'Someone with this email already has an account.' };
  }
  if (input.managerId !== null && !(await isValidManager(input.managerId))) {
    return { ok: false, field: 'managerId', message: 'Choose an active manager.' };
  }
  const token = newToken();
  const inviteId = await withTransaction(async (client) => {
    await client.query('delete from invites where email = $1 and accepted_at is null', [input.email]);
    const { rows } = await client.query<{ id: number }>(
      `insert into invites (email, name, roles, manager_id, token_hash, expires_at, created_by)
       values ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7) returning id`,
      [input.email, input.name, input.roles, input.managerId, hashToken(token), INVITE_DAYS, input.createdBy],
    );
    if (within) await within(client, rows[0].id);
    return rows[0].id;
  });
  return { ok: true, token, inviteId, expiresInDays: INVITE_DAYS };
}
