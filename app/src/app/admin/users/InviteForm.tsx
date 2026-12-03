'use client';

import { useActionState } from 'react';
import { CopyField } from '@/components/CopyField';
import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import type { ActionState } from '@/lib/action-state';
import { ROLE_LABELS, ROLES } from '@/lib/roles';
import type { InviteCreated } from './actions';
import { createInviteAction } from './actions';

const start: ActionState<InviteCreated> = { ok: false };

export function InviteForm({ managers }: { managers: { id: number; name: string }[] }) {
  const [state, action] = useActionState(createInviteAction, start);
  const errors = state.errors ?? {};
  return (
    <div className="stack">
      {/* The key clears the form after each successful invite. */}
      <form action={action} className="form form-wide" key={state.data?.link ?? 'new'}>
        <FormMessage state={state} />
        {state.ok && state.data ? (
          <p className={state.data.emailStatus === 'failed' ? 'notice notice-warn' : 'muted'} role="status" data-testid="email-status" data-email-status={state.data.emailStatus}>
            {state.data.emailNote}
          </p>
        ) : null}
        {state.ok && state.data ? (
          <CopyField
            id="invite-link"
            label={`Invite link for ${state.data.email} (valid for ${state.data.expiresInDays} days)`}
            value={state.data.link}
          />
        ) : null}
        <div className="form-grid">
          <Field label="Email" name="email" type="email" required maxLength={254} error={errors.email} />
          <Field label="Name" name="name" required maxLength={120} error={errors.name} />
        </div>
        <fieldset className="fieldset">
          <legend>Roles</legend>
          {ROLES.map((role) => (
            <CheckField key={role} label={ROLE_LABELS[role]} name="roles" value={role} />
          ))}
          {errors.roles ? (
            <p className="field-error" role="alert">
              {errors.roles}
            </p>
          ) : null}
        </fieldset>
        <Field label="Reports to" name="managerId" error={errors.managerId} hint="Leave empty for someone with no manager.">
          <select id="managerId" name="managerId" defaultValue="">
            <option value="">No manager</option>
            {managers.map((manager) => (
              <option key={manager.id} value={manager.id}>
                {manager.name}
              </option>
            ))}
          </select>
        </Field>
        <div>
          <SubmitButton pendingLabel="Creating">Create invite</SubmitButton>
        </div>
      </form>
    </div>
  );
}
