'use server';

import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { checkPassword, createSession, hashPassword, PASSWORD_MIN_LENGTH, requireUser } from '@/lib/auth';
import { query } from '@/lib/db';

const PasswordInput = z
  .object({
    current: z.string().min(1, 'Enter your current password.').max(200),
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
      .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Use 72 characters or fewer.'),
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, { path: ['confirm'], message: 'The two passwords do not match.' })
  .refine((value) => value.password !== value.current, { path: ['password'], message: 'Choose a password different from the current one.' });

/** Change the signed-in person's own password. The current password is required. */
export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = PasswordInput.safeParse({
    current: formData.get('current') ?? '',
    password: formData.get('password') ?? '',
    confirm: formData.get('confirm') ?? '',
  });
  if (!parsed.success) return invalid(parsed.error);
  if (!(await checkPassword(user.id, parsed.data.current))) {
    return fail('Check the highlighted fields.', { current: 'That is not your current password.' });
  }
  await query('update users set password_hash = $2 where id = $1', [user.id, await hashPassword(parsed.data.password)]);
  // Sign out every other device, and keep this one signed in with a fresh session.
  await query('delete from sessions where user_id = $1', [user.id]);
  await query('delete from reset_tokens where user_id = $1 and used_at is null', [user.id]);
  await createSession(user.id);
  return { ok: true, message: 'Password changed. Other devices have been signed out.' };
}
