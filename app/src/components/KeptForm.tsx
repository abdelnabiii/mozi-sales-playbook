'use client';

import type { FormEvent, ReactNode } from 'react';
import { startTransition, useActionState } from 'react';
import type { ActionState } from '@/lib/action-state';
import { initialState } from '@/lib/action-state';

/**
 * useActionState for a long form. React clears an uncontrolled form after its action runs, so a
 * validation error would wipe everything typed. Submitting through `onSubmit` keeps the fields as
 * they are: use <form onSubmit={onSubmit}> with <KeptSubmit pending={pending}> instead of
 * <form action={action}> with <SubmitButton>.
 */
export function useKeptForm(action: (prev: ActionState, formData: FormData) => Promise<ActionState>) {
  const [state, dispatch, pending] = useActionState(action, initialState);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  };
  return { state, onSubmit, pending };
}

/** The submit button for a form driven by useKeptForm. */
export function KeptSubmit({ pending, small, children }: { pending: boolean; small?: boolean; children: ReactNode }) {
  return (
    <button type="submit" className={`button button-primary${small ? ' button-small' : ''}`} disabled={pending} aria-busy={pending || undefined}>
      {pending ? 'Saving' : children}
    </button>
  );
}
