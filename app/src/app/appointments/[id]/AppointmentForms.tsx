'use client';

import type { ReactNode } from 'react';
import { useActionState, useState } from 'react';
import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import type { Outcome } from '@/lib/appointments';
import { OUTCOME_TAG_LABELS, OUTCOMES } from '@/lib/appointments';
import { markConfirmedAction, recordOutcomeAction, saveCallRecordAction, setStatusAction } from './actions';

export function ConfirmForm({ appointmentId }: { appointmentId: number }) {
  const [state, action] = useActionState(markConfirmedAction, initialState);
  return (
    <form action={action} className="row">
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <SubmitButton variant="secondary">Mark confirmed</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

const STATUS_BUTTONS = [
  { status: 'held', label: 'Mark held', variant: 'primary' },
  { status: 'no_show', label: 'Mark no-show', variant: 'secondary' },
  { status: 'cancelled', label: 'Mark cancelled', variant: 'quiet' },
] as const;

function StatusButton({ appointmentId, status, label, variant }: { appointmentId: number } & (typeof STATUS_BUTTONS)[number]) {
  const [state, action] = useActionState(setStatusAction, initialState);
  return (
    <form action={action} className="row">
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton variant={variant}>{label}</SubmitButton>
      {state.message && !state.ok ? <FormMessage state={state} /> : null}
    </form>
  );
}

/** Held, no-show or cancelled: one button each. */
export function StatusForms({ appointmentId }: { appointmentId: number }) {
  return (
    <div className="row">
      {STATUS_BUTTONS.map((button) => (
        <StatusButton key={button.status} appointmentId={appointmentId} {...button} />
      ))}
    </div>
  );
}

/**
 * The outcome of a held call: exactly the four tags. Closed asks for the sale, next
 * meeting books the follow-up in the same form, opted out asks for confirmation.
 */
export function OutcomeForm({
  appointmentId,
  zone,
  selfGeneratedDefault,
  noteSaved,
  nextMeetingScript,
}: {
  appointmentId: number;
  zone: string;
  selfGeneratedDefault: boolean;
  /** False until the call note has been saved or updated for this call. */
  noteSaved: boolean;
  /** The playbook's two-time wording, shown when "next meeting" is chosen. */
  nextMeetingScript?: ReactNode;
}) {
  const [state, action] = useActionState(recordOutcomeAction, initialState);
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide" data-form="outcome">
      <FormMessage state={state} />
      {!noteSaved ? (
        <p className="notice notice-warn" role="status">
          Save or update the call note above first. Every outcome needs the note.
        </p>
      ) : null}
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <fieldset className="fieldset">
        <legend>Outcome</legend>
        {OUTCOMES.map((value) => (
          <div className="check" key={value}>
            <input type="radio" id={`outcome-${value}`} name="outcome" value={value} checked={outcome === value} onChange={() => setOutcome(value)} required />
            <label htmlFor={`outcome-${value}`}>{OUTCOME_TAG_LABELS[value]}</label>
          </div>
        ))}
        {errors.outcome ? (
          <p className="field-error" role="alert">
            {errors.outcome}
          </p>
        ) : null}
      </fieldset>

      {outcome === 'closed' ? (
        <div className="form-grid">
          <Field
            label="Sale amount"
            name="amount"
            inputMode="decimal"
            maxLength={12}
            error={errors.amount}
            hint="Optional: leave empty if it is not known yet."
          />
          <CheckField
            label="Self-generated (the closer booked this buyer from their own outbound)"
            name="selfGenerated"
            defaultChecked={selfGeneratedDefault}
          />
        </div>
      ) : null}

      {outcome === 'next_meeting' ? (
        <>
          <div className="form-grid">
            <Field
              label="Next meeting date and time"
              name="followUpAt"
              type="datetime-local"
              required
              error={errors.followUpAt}
              hint={`In the team's time zone (${zone}). Book it before the call ends, offering two specific times.`}
            />
            <CheckField label="Every decision maker will attend the next meeting" name="decisionMakers" />
          </div>
          {nextMeetingScript}
        </>
      ) : null}

      {outcome === 'opted_out' ? (
        <>
          <CheckField
            label="I confirm this buyer asked not to be contacted"
            name="confirmOptOut"
            hint="The lead leaves every queue and no more attempts or messages can be logged."
          />
          {errors.confirmOptOut ? (
            <p className="field-error" role="alert">
              {errors.confirmOptOut}
            </p>
          ) : null}
        </>
      ) : null}

      <CheckField label="An offer was made on this call" name="offerMade" />
      <Field
        label="Recording link"
        name="recordingUrl"
        type="url"
        maxLength={2000}
        placeholder="https://"
        error={errors.recordingUrl}
        hint="A link to the call recording, if there is one."
      />
      <div>
        <SubmitButton>Record outcome</SubmitButton>
      </div>
    </form>
  );
}

/** Correct the offer-made flag or the recording link once the outcome is tagged. */
export function CallRecordForm({ appointmentId, offerMade, recordingUrl }: { appointmentId: number; offerMade: boolean; recordingUrl: string | null }) {
  const [state, action] = useActionState(saveCallRecordAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide">
      <FormMessage state={state} />
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <CheckField label="An offer was made on this call" name="offerMade" defaultChecked={offerMade} />
      <Field label="Recording link" name="recordingUrl" type="url" maxLength={2000} defaultValue={recordingUrl ?? ''} placeholder="https://" error={errors.recordingUrl} />
      <div>
        <SubmitButton variant="secondary">Save call record</SubmitButton>
      </div>
    </form>
  );
}
