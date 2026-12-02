'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { createSession, destroySession, hashPassword, normaliseEmail, PASSWORD_MIN_LENGTH } from '@/lib/auth';
import { withTransaction } from '@/lib/db';

const SetupInput = z
  .object({
    email: z.string().trim().email('Enter a valid email address.').max(254),
    name: z.string().trim().min(1, 'Enter your name.').max(120),
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
      .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Use 72 characters or fewer.'),
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, { path: ['confirm'], message: 'The two passwords do not match.' });

const CLOSED = 'Setup is not available. Sign in, or ask top management for an invite.';

/** Email allowed to create the first account, or null when setup is switched off. */
export async function setupEmail(): Promise<string | null> {
  const value = process.env.SETUP_EMAIL;
  return value ? normaliseEmail(value) : null;
}

/**
 * Creates the first top-management account. Works only while the users table is empty and only for
 * the address in SETUP_EMAIL. There is no session to check: these two conditions are the guard.
 */
export async function setupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const allowed = await setupEmail();
  if (!allowed) return fail(CLOSED);
  const parsed = SetupInput.safeParse({
    email: formData.get('email'),
    name: formData.get('name'),
    password: formData.get('password'),
    confirm: formData.get('confirm'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const { name, password } = parsed.data;
  if (normaliseEmail(parsed.data.email) !== allowed) return fail(CLOSED);
  const passwordHash = await hashPassword(password);

  const userId = await withTransaction(async (client) => {
    // Serialise concurrent attempts, then re-check that no user exists.
    await client.query('select pg_advisory_xact_lock(727001)');
    const count = await client.query<{ n: string }>('select count(*)::text as n from users');
    if (count.rows[0].n !== '0') return null;
    const created = await client.query<{ id: number }>(
      `insert into users (email, name, password_hash, roles) values ($1, $2, $3, $4) returning id`,
      [allowed, name, passwordHash, ['exec']],
    );
    return created.rows[0].id;
  });

  if (userId === null) return fail(CLOSED);
  await destroySession();
  await createSession(userId);
  redirect('/');
}
