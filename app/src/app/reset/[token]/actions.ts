'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { createSession, destroySession, hashPassword, hashToken, PASSWORD_MIN_LENGTH } from '@/lib/auth';
import { withTransaction } from '@/lib/db';

const ResetInput = z
  .object({
    token: z.string().min(20).max(200),
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
      // bcrypt reads only the first 72 bytes.
      .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Use 72 characters or fewer.'),
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, { path: ['confirm'], message: 'The two passwords do not match.' });

const GONE = 'This reset link is no longer valid. Ask top management for a new one.';

/** The reset token is the credential here, so there is no requireUser(). It works once. */
export async function resetPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = ResetInput.safeParse({
    token: formData.get('token'),
    password: formData.get('password'),
    confirm: formData.get('confirm'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const passwordHash = await hashPassword(parsed.data.password);

  const userId = await withTransaction(async (client) => {
    const found = await client.query<{ id: number; user_id: number }>(
      `select t.id, t.user_id from reset_tokens t join users u on u.id = t.user_id
        where t.token_hash = $1 and t.used_at is null and t.expires_at > now() and u.active
        for update of t`,
      [hashToken(parsed.data.token)],
    );
    const row = found.rows[0];
    if (!row) return null;
    await client.query('update users set password_hash = $2 where id = $1', [row.user_id, passwordHash]);
    await client.query('update reset_tokens set used_at = now() where id = $1', [row.id]);
    // Anyone signed in with the old password is signed out.
    await client.query('delete from sessions where user_id = $1', [row.user_id]);
    return row.user_id;
  });
  if (userId === null) return fail(GONE);
  await destroySession();
  await createSession(userId);
  redirect('/');
}
