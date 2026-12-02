'use client';

import { useActionState } from 'react';
import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { acceptInviteAction } from './actions';

export function AcceptForm({ token, email, name, minLength }: { token: string; email: string; name: string; minLength: number }) {
  const [state, action] = useActionState(acceptInviteAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form">
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <Field label="Email" name="email" type="email" value={email} readOnly autoComplete="username" />
      <Field label="Your name" name="name" defaultValue={name} required maxLength={120} autoComplete="name" error={errors.name} />
      <Field
        label="Choose a password"
        name="password"
        type="password"
        required
        minLength={minLength}
        autoComplete="new-password"
        hint={`At least ${minLength} characters.`}
        error={errors.password}
      />
      <Field
        label="Repeat the password"
        name="confirm"
        type="password"
        required
        autoComplete="new-password"
        error={errors.confirm}
      />
      <SubmitButton pendingLabel="Setting up">Create my account</SubmitButton>
    </form>
  );
}
