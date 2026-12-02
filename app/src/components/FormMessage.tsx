import type { ActionState } from '@/lib/action-state';

/** The whole-form message from a Server Action: green when it worked, red when it did not. */
export function FormMessage({ state }: { state: ActionState<unknown> }) {
  if (!state.message) return null;
  return (
    <p className={state.ok ? 'form-message form-message-ok' : 'form-message form-message-error'} role="status">
      {state.message}
    </p>
  );
}
