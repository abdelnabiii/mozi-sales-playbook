'use client';

import type { ReactNode } from 'react';
import { useActionState, useEffect, useRef, useState } from 'react';
import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { KeptSubmit, useKeptForm } from '@/components/KeptForm';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import type { AppointmentStatus, Outcome } from '@/lib/appointments';
import { APPOINTMENT_STATUS_LABELS, OUTCOME_TAG_LABELS, OUTCOMES } from '@/lib/appointments';
import { correctOutcomeAction, markConfirmedAction, recordOutcomeAction, saveCallRecordAction, setStatusAction } from './actions';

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

const CORRECTION_STATUSES: readonly AppointmentStatus[] = ['held', 'no_show', 'cancelled', 'scheduled'];
const CORRECTION_STATUS_LABELS: Record<AppointmentStatus, string> = {
  ...APPOINTMENT_STATUS_LABELS,
  scheduled: 'Scheduled (not held yet: put it back in the calendar)',
};

/**
 * Correct what was recorded for a call. The fields that a change needs appear as the choice is
 * made: the sale for closed, the follow-up time for next meeting, the confirmations for an opt-out
 * applied or reversed. A reason is always required and is kept in the history below.
 */
export function CorrectionForm({
  appointmentId,
  zone,
  current,
  selfGeneratedDefault,
  canReverseOptOut,
}: {
  appointmentId: number;
  zone: string;
  current: { status: AppointmentStatus; outcome: Outcome | null };
  selfGeneratedDefault: boolean;
  /** A manager or top management: only they change a call away from opted out. */
  canReverseOptOut: boolean;
}) {
  // Submitted without React clearing the form (KeptForm): the choices are controlled, and a refused
  // correction must leave them, the reason and the ticks exactly as they were.
  const { state, onSubmit, pending } = useKeptForm(correctOutcomeAction);
  const [status, setStatus] = useState<AppointmentStatus>(current.status);
  const [outcome, setOutcome] = useState<Outcome | ''>(current.outcome ?? '');
  const reason = useRef<HTMLTextAreaElement>(null);
  // Once a correction is saved, the reason belongs to it: the next one needs its own.
  useEffect(() => {
    if (state.ok && reason.current) reason.current.value = '';
  }, [state]);
  const errors = state.errors ?? {};
  const chosen = status === 'held' ? outcome : '';
  const toClosed = chosen === 'closed' && current.outcome !== 'closed';
  const toNextMeeting = chosen === 'next_meeting' && current.outcome !== 'next_meeting';
  const toOptedOut = chosen === 'opted_out' && current.outcome !== 'opted_out';
  const fromOptedOut = current.outcome === 'opted_out' && chosen !== 'opted_out';
  const consequences = [
    current.outcome === 'closed' && chosen !== 'closed' ? 'The sale linked to this call will be removed.' : '',
    current.outcome === 'next_meeting' && chosen !== 'next_meeting' ? 'The follow-up this call booked will be cancelled if it is still in the calendar.' : '',
    toClosed ? 'A sale will be created for this call.' : '',
    toOptedOut ? 'The lead will be opted out: it leaves every queue and anything in the calendar is cancelled.' : '',
    fromOptedOut ? 'The opt-out will be reversed.' : '',
  ].filter(Boolean);
  return (
    <form onSubmit={onSubmit} className="form form-wide" data-form="correction">
      <FormMessage state={state} />
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <div className="form-grid">
        <Field label="What happened" name="correction-status" error={errors.status}>
          <select id="correction-status" name="status" value={status} onChange={(event) => setStatus(event.target.value as AppointmentStatus)}>
            {CORRECTION_STATUSES.map((value) => (
              <option key={value} value={value}>
                {CORRECTION_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Corrected outcome" name="correction-outcome" error={errors.outcome} hint={status === 'held' ? undefined : 'Only a held call has an outcome.'}>
          <select id="correction-outcome" name="outcome" value={chosen} onChange={(event) => setOutcome(event.target.value as Outcome | '')} disabled={status !== 'held'}>
            <option value="">No outcome recorded</option>
            {OUTCOMES.map((value) => (
              <option key={value} value={value}>
                {OUTCOME_TAG_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {consequences.length > 0 ? (
        <p className="notice notice-warn" role="status" data-testid="correction-consequences">
          {consequences.join(' ')}
        </p>
      ) : null}
      {toClosed ? (
        <div className="form-grid">
          <Field label="Corrected sale amount" name="correction-amount" error={errors.amount} hint="Optional: leave empty if it is not known yet.">
            <input id="correction-amount" name="amount" inputMode="decimal" maxLength={12} />
          </Field>
          <CheckField label="Self-generated (the closer booked this buyer from their own outbound)" name="selfGenerated" id="correction-self-generated" defaultChecked={selfGeneratedDefault} />
        </div>
      ) : null}
      {toNextMeeting ? (
        <div className="form-grid">
          <Field label="Corrected next meeting date and time" name="correction-follow-up" error={errors.followUpAt} hint={`In the team's time zone (${zone}).`}>
            <input id="correction-follow-up" name="followUpAt" type="datetime-local" required />
          </Field>
          <CheckField label="Every decision maker will attend the next meeting" name="decisionMakers" id="correction-decision-makers" />
        </div>
      ) : null}
      {toOptedOut ? (
        <>
          <CheckField label="I confirm this buyer asked not to be contacted" name="confirmOptOut" id="correction-confirm-opt-out" />
          {errors.confirmOptOut ? (
            <p className="field-error" role="alert">
              {errors.confirmOptOut}
            </p>
          ) : null}
        </>
      ) : null}
      {fromOptedOut ? (
        canReverseOptOut ? (
          <>
            <CheckField label="I confirm the buyer asked to be contacted again" name="confirmContact" id="correction-confirm-contact" />
            {errors.confirmContact ? (
              <p className="field-error" role="alert">
                {errors.confirmContact}
              </p>
            ) : null}
          </>
        ) : (
          <p className="notice notice-bad" role="status">
            Changing a call away from opted out reverses the opt-out. Only a manager or top management can do that.
          </p>
        )
      ) : null}
      <Field label="Reason for the correction" name="correction-reason" error={errors.reason} hint="Required. It is kept in the history with your name and the time.">
        <textarea id="correction-reason" name="reason" rows={2} maxLength={1000} required ref={reason} />
      </Field>
      <div>
        <KeptSubmit pending={pending}>Save correction</KeptSubmit>
      </div>
    </form>
  );
}
