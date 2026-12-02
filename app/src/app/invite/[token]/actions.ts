'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { createSession, destroySession, hashPassword, hashToken, PASSWORD_MIN_LENGTH } from '@/lib/auth';
import { withTransaction } from '@/lib/db';
import { normaliseRoles } from '@/lib/roles';

const AcceptInput = z
  .object({
    token: z.string().min(20).max(200),
    name: z.string().trim().min(1, 'Enter your name.').max(120),
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
      // bcrypt reads only the first 72 bytes.
      .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Use 72 characters or fewer.'),
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, { path: ['confirm'], message: 'The two passwords do not match.' });

const GONE = 'This invite link is no longer valid. Ask top management for a new one.';

type InviteRow = { id: number; email: string; roles: string[]; manager_id: number | null };

/** The invite token is the credential here, so there is no requireUser(). */
export async function acceptInviteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = AcceptInput.safeParse({
    token: formData.get('token'),
    name: formData.get('name'),
    password: formData.get('password'),
    confirm: formData.get('confirm'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const { token, name, password } = parsed.data;
  const passwordHash = await hashPassword(password);

  const userId = await withTransaction(async (client) => {
    const found = await client.query<InviteRow>(
      `select id, email, roles, manager_id from invites
        where token_hash = $1 and accepted_at is null and expires_at > now()
        for update`,
      [hashToken(token)],
    );
    const invite = found.rows[0];
    if (!invite) return null;
    const roles = normaliseRoles(invite.roles);
    if (roles.length === 0) return null;
    const created = await client.query<{ id: number }>(
      `insert into users (email, name, password_hash, roles, manager_id)
       values ($1, $2, $3, $4, (select id from users where id = $5 and active))
       on conflict (email) do nothing
       returning id`,
      [invite.email, name, passwordHash, roles, invite.manager_id],
    );
    if (!created.rows[0]) return null;
    await client.query('update invites set accepted_at = now() where id = $1', [invite.id]);
    // A hire made from the hiring pipeline: link the applicant to the account just created.
    const linked = await client.query<{ id: number }>(
      `update applicants set user_id = $1 where user_id is null and stage = 'hired' and (invite_id = $2 or lower(email) = $3) returning id`,
      [created.rows[0].id, invite.id, invite.email],
    );
    for (const row of linked.rows) {
      await client.query(`insert into applicant_events (applicant_id, kind, note, user_id) values ($1, 'linked', 'Invite accepted: account created.', $2)`, [row.id, created.rows[0].id]);
    }
    return created.rows[0].id;
  });

  if (userId === null) return fail(GONE);
  await destroySession();
  await createSession(userId);
  redirect('/');
}
