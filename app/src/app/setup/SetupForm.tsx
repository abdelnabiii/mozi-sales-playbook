'use client';

import { useActionState } from 'react';
import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { setupAction } from './actions';

export function SetupForm({ minLength }: { minLength: number }) {
  const [state, action] = useActionState(setupAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form">
      <FormMessage state={state} />
      <Field label="Email" name="email" type="email" required autoComplete="username" error={errors.email} />
      <Field label="Your name" name="name" required maxLength={120} autoComplete="name" error={errors.name} />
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
      <Field label="Repeat the password" name="confirm" type="password" required autoComplete="new-password" error={errors.confirm} />
      <SubmitButton pendingLabel="Setting up">Create the first account</SubmitButton>
    </form>
  );
}
