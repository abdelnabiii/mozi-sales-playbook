'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { markSequenceMessageSentAction } from '@/lib/sequence-actions';

/** "Mark as sent" for a closer's sequence step. `caution` is the playbook's "use only when true" note. */
export function MarkSequenceSentForm({
  leadId,
  templateKey,
  label,
  caution,
}: {
  leadId: number;
  templateKey: string;
  label: string;
  caution?: string | null;
}) {
  const [state, action] = useActionState(markSequenceMessageSentAction, initialState);
  return (
    <form action={action} className="row">
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="templateKey" value={templateKey} />
      <SubmitButton variant="secondary" small>
        Mark sent: {label}
      </SubmitButton>
      {caution ? (
        <span className="caution" data-caution={templateKey}>
          {caution}
        </span>
      ) : null}
      {state.message && !state.ok ? <FormMessage state={state} /> : null}
    </form>
  );
}
