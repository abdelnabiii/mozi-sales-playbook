'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { destroySession, login } from '@/lib/auth';
import { callerHash } from '@/lib/public-limit';
import { LOGIN_LIMITS } from '@/lib/rate-limits';

const LoginInput = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

// One message for an unknown email, a wrong password and a deactivated user.
const INVALID = 'That email and password do not match.';

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = LoginInput.safeParse({ email: formData.get('email'), password: formData.get('password') });
  if (!parsed.success) return fail(INVALID);

  const result = await login(parsed.data.email, parsed.data.password, await callerHash());
  if (!result.ok) {
    return fail(result.reason === 'rate_limited' ? `Too many attempts. Wait ${LOGIN_LIMITS.windowMinutes} minutes and try again.` : INVALID);
  }
  redirect('/');
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect('/login');
}
