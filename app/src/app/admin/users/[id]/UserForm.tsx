'use client';

import { useActionState } from 'react';
import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { ROLE_LABELS, ROLES } from '@/lib/roles';
import { updateUserAction } from '../actions';

export function UserForm({
  user,
  managers,
  isSelf,
}: {
  user: { id: number; roles: string[]; managerId: number | null; active: boolean };
  managers: { id: number; name: string }[];
  isSelf: boolean;
}) {
  const [state, action] = useActionState(updateUserAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form">
      <FormMessage state={state} />
      <input type="hidden" name="id" value={user.id} />
      <fieldset className="fieldset">
        <legend>Roles</legend>
        {ROLES.map((role) => {
          const locked = isSelf && role === 'exec';
          return (
            <CheckField
              key={role}
              label={ROLE_LABELS[role]}
              name="roles"
              value={role}
              defaultChecked={user.roles.includes(role)}
              disabled={locked}
              hint={locked ? 'You cannot remove this from yourself.' : undefined}
            />
          );
        })}
        {/* A disabled checkbox is not submitted, so send the locked role separately. */}
        {isSelf ? <input type="hidden" name="roles" value="exec" /> : null}
        {errors.roles ? (
          <p className="field-error" role="alert">
            {errors.roles}
          </p>
        ) : null}
      </fieldset>
      <Field label="Reports to" name="managerId" error={errors.managerId}>
        <select id="managerId" name="managerId" defaultValue={user.managerId ?? ''}>
          <option value="">No manager</option>
          {managers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.name}
            </option>
          ))}
        </select>
      </Field>
      <fieldset className="fieldset">
        <legend>State</legend>
        <CheckField
          label="Active (can sign in)"
          name="active"
          defaultChecked={user.active}
          disabled={isSelf}
          hint={isSelf ? 'You cannot deactivate yourself.' : undefined}
        />
        {isSelf ? <input type="hidden" name="active" value="on" /> : null}
      </fieldset>
      <div>
        <SubmitButton>Save changes</SubmitButton>
      </div>
    </form>
  );
}
