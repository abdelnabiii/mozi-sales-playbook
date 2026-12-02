'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import type { ActionState } from '@/lib/action-state';
import { initialState } from '@/lib/action-state';
import type { ReferredCreated } from '@/lib/referral-actions';
import { addReferredLeadAction, logReferralAskAction } from '@/lib/referral-actions';

/** Record that the customer was asked for a referral: on the closing call (`onCall`) or in follow-up. */
export function ReferralAskForm({ leadId, appointmentId = null, onCall }: { leadId: number; appointmentId?: number | null; onCall: boolean }) {
  const [state, action] = useActionState(logReferralAskAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form" data-form="referral-ask">
      <FormMessage state={state} />
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="appointmentId" value={appointmentId ?? ''} />
      <input type="hidden" name="onCall" value={onCall ? 'true' : 'false'} />
      <Field
        label="Names received"
        name="namesReceived"
        type="number"
        min={0}
        max={50}
        defaultValue={0}
        required
        error={errors.namesReceived}
        hint={onCall ? 'Asked on the call. Enter 0 if they gave no name.' : 'Asked in follow-up. Enter 0 if they gave no name.'}
      />
      <div>
        <SubmitButton variant="secondary">Log referral ask</SubmitButton>
      </div>
    </form>
  );
}

const start: ActionState<ReferredCreated> = { ok: false };

/** Add one person the customer named as a new lead. The form clears after each one so the next can be added. */
export function ReferredLeadForm({ customerLeadId, appointmentId = null }: { customerLeadId: number; appointmentId?: number | null }) {
  const [state, action] = useActionState(addReferredLeadAction, start);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide" key={state.data?.id ?? 'new'} data-form="referred-lead">
      <FormMessage state={state} />
      {state.ok && state.data ? (
        <p>
          <Link href={`/leads/${state.data.id}`}>Open {state.data.name}</Link>
        </p>
      ) : null}
      <input type="hidden" name="customerLeadId" value={customerLeadId} />
      <input type="hidden" name="appointmentId" value={appointmentId ?? ''} />
      <div className="form-grid">
        <Field label="Referred person's name" name="referredName" required maxLength={200} error={errors.referredName} />
        <Field label="Referred person's phone" name="referredPhone" type="tel" maxLength={40} error={errors.referredPhone} />
        <Field label="Referred person's email" name="referredEmail" type="email" maxLength={254} error={errors.referredEmail} />
      </div>
      <div>
        <SubmitButton variant="secondary">Add referral lead</SubmitButton>
      </div>
    </form>
  );
}
