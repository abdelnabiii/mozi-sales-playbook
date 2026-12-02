'use client';

import { useActionState } from 'react';
import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { resetPasswordAction } from './actions';

export function ResetForm({ token, email, minLength }: { token: string; email: string; minLength: number }) {
  const [state, action] = useActionState(resetPasswordAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form">
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <Field label="Email" name="email" type="email" value={email} readOnly autoComplete="username" />
      <Field
        label="New password"
        name="password"
        type="password"
        required
        minLength={minLength}
        autoComplete="new-password"
        hint={`At least ${minLength} characters.`}
        error={errors.password}
      />
      <Field label="Repeat the new password" name="confirm" type="password" required autoComplete="new-password" error={errors.confirm} />
      <SubmitButton pendingLabel="Saving">Set new password</SubmitButton>
    </form>
  );
}
