'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { takeFromPoolAction } from './actions';

/** "Take next lead" for the closer's daily block. Only the count is shown: a closer does not see who is in the pool. */
export function TakeFromPool({ waiting }: { waiting: number }) {
  const [state, action] = useActionState(takeFromPoolAction, initialState);
  return (
    <form action={action} className="row take-next" data-form="closer-pool">
      <SubmitButton pendingLabel="Taking">Take next lead</SubmitButton>
      <span className="muted" data-testid="closer-pool-count">
        {waiting === 0 ? 'No lead is waiting in the pool.' : `${waiting} ${waiting === 1 ? 'lead is' : 'leads are'} waiting in the pool. The newest opt-in comes first.`}
      </span>
      <FormMessage state={state} />
    </form>
  );
}
