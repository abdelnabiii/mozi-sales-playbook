'use client';

import type { ReactNode } from 'react';
import type { ActionState } from '@/lib/action-state';
import { CopyField } from './CopyField';
import { FormMessage } from './FormMessage';
import { KeptSubmit, useKeptForm } from './KeptForm';

type LinkData = { link?: string; linkLabel?: string } | undefined;

/**
 * A form whose fields are rendered by a Server Component and whose action is a Server Action
 * passed in as a prop. It keeps what was typed after a validation error (see KeptForm), shows the
 * action's message and its field errors as a list, and shows a copy field when the action
 * returns a link in `data` (an invite or a survey link, shown once).
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  className = 'form form-wide',
  small,
  name,
}: {
  /** Any Server Action in the useActionState shape, whatever it returns in `data`. */
  action: (prev: never, formData: FormData) => Promise<ActionState<unknown>>;
  children?: ReactNode;
  submitLabel: string;
  className?: string;
  small?: boolean;
  /** Sets data-form, for the smoke scripts. */
  name?: string;
}) {
  const { state, onSubmit, pending } = useKeptForm(action as unknown as (prev: ActionState, formData: FormData) => Promise<ActionState>);
  const errors = Object.entries(state.errors ?? {});
  const data = (state as ActionState<LinkData>).data;
  return (
    <form onSubmit={onSubmit} className={className} data-form={name}>
      <FormMessage state={state} />
      {errors.length > 0 ? (
        <ul className="form-errors" role="alert">
          {errors.map(([field, message]) => (
            <li key={field} data-error-for={field}>{message}</li>
          ))}
        </ul>
      ) : null}
      {state.ok && data?.link ? <CopyField id={`${name ?? 'form'}-link`} label={data.linkLabel ?? 'Link'} value={data.link} /> : null}
      {children}
      <div>
        <KeptSubmit pending={pending} small={small}>{submitLabel}</KeptSubmit>
      </div>
    </form>
  );
}
