'use client';

import { useActionState } from 'react';
import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { changePasswordAction } from './actions';

export function AccountForm({ email, minLength }: { email: string; minLength: number }) {
  const [state, action] = useActionState(changePasswordAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form" key={state.ok ? 'done' : 'form'}>
      <FormMessage state={state} />
      <input type="hidden" name="username" value={email} autoComplete="username" readOnly />
      <Field label="Current password" name="current" type="password" required autoComplete="current-password" error={errors.current} />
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
      <div>
        <SubmitButton>Change password</SubmitButton>
      </div>
    </form>
  );
}
