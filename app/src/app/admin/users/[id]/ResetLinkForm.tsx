'use client';

import { useActionState } from 'react';
import { CopyField } from '@/components/CopyField';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import type { ActionState } from '@/lib/action-state';
import type { ResetLinkCreated } from '../actions';
import { createResetLinkAction } from '../actions';

const start: ActionState<ResetLinkCreated> = { ok: false };

export function ResetLinkForm({ userId, disabled }: { userId: number; disabled: boolean }) {
  const [state, action] = useActionState(createResetLinkAction, start);
  return (
    <form action={action} className="form form-wide">
      <FormMessage state={state} />
      {state.ok && state.data ? (
        <p className={state.data.emailStatus === 'failed' ? 'notice notice-warn' : 'muted'} role="status" data-testid="email-status" data-email-status={state.data.emailStatus}>
          {state.data.emailNote}
        </p>
      ) : null}
      {state.ok && state.data ? <CopyField id="reset-link" label={`Reset link (valid for ${state.data.hours} hours, works once)`} value={state.data.link} /> : null}
      <input type="hidden" name="id" value={userId} />
      <div>
        {disabled ? <p className="muted">Reactivate this person before generating a link.</p> : <SubmitButton variant="secondary" pendingLabel="Generating">Generate reset link</SubmitButton>}
      </div>
    </form>
  );
}
