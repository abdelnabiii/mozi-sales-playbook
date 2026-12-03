'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { takeNextLeadAction } from './actions';

/** `blocked`: the rep's ramp cap on connects is reached, so there is nobody further to call today. */
export function TakeNextLead({ waiting, blocked = false }: { waiting: number; blocked?: boolean }) {
  const [state, action] = useActionState(takeNextLeadAction, initialState);
  return (
    <form action={action} className="row take-next">
      <SubmitButton pendingLabel="Taking" disabled={blocked}>
        Take next lead
      </SubmitButton>
      <span className="muted" data-testid="pool-count">
        {waiting === 0 ? 'No unassigned new leads are waiting.' : `${waiting} unassigned new ${waiting === 1 ? 'lead is' : 'leads are'} waiting. The oldest comes first.`}
      </span>
      <FormMessage state={state} />
    </form>
  );
}
