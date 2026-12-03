'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

/** A submit button that disables itself while its form is being sent. */
export function SubmitButton({
  children,
  variant = 'primary',
  small,
  pendingLabel = 'Saving',
  disabled = false,
}: {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'danger' | 'quiet';
  small?: boolean;
  pendingLabel?: string;
  /** Switched off for a reason the form states beside it. */
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={`button button-${variant}${small ? ' button-small' : ''}`}
      disabled={pending || disabled}
      aria-busy={pending || undefined}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
