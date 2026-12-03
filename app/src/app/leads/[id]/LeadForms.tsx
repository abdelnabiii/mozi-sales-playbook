'use client';

import { useActionState, useMemo, useState } from 'react';
import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import type { QualificationTests } from '@/lib/booking';
import { QUALIFICATION_TESTS, TEST_LABELS, validateBooking } from '@/lib/booking';
import type { AttemptChannel } from '@/lib/leads';
import { ATTEMPT_CHANNELS, CHANNEL_LABELS, NO_TIER_LABEL, OUTCOME_LABELS, OUTCOMES_BY_CHANNEL, STATUS_LABELS, TIER_FIELD_LABEL, tierLabel, TIERS } from '@/lib/leads';
import type { LeadStatus } from '@/lib/leads';
import { zonedToUtc } from '@/lib/time';
import {
  bookAppointmentAction,
  logAttemptAction,
  markMessageSentAction,
  optOutAction,
  reverseOptOutAction,
  saveQualificationAction,
  setTestLeadAction,
  updateLeadAction,
} from './actions';

type Person = { id: number; name: string };

// ---------- details ----------

export type DetailsValues = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source_detail: string | null;
  tier: string | null;
  status: string;
  notes: string | null;
  setter_id: number | null;
  closer_id: number | null;
};

export function DetailsForm({
  lead,
  statuses,
  owners,
}: {
  lead: DetailsValues;
  /** The statuses this lead can be moved to by hand, including its current one. */
  statuses: string[];
  /** Given only to a manager or top management, who may reassign the lead. */
  owners?: { setters: Person[]; closers: Person[] };
}) {
  const [state, action] = useActionState(updateLeadAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide">
      <FormMessage state={state} />
      <input type="hidden" name="leadId" value={lead.id} />
      <div className="form-grid">
        <Field label="Lead name" name="name" defaultValue={lead.name} required maxLength={200} error={errors.name} />
        <Field label="Company" name="company" defaultValue={lead.company ?? ''} maxLength={200} error={errors.company} />
        <Field label="Email" name="email" type="email" defaultValue={lead.email ?? ''} maxLength={254} error={errors.email} />
        <Field label="Phone" name="phone" type="tel" defaultValue={lead.phone ?? ''} maxLength={40} error={errors.phone} />
        <Field label="Source detail" name="source_detail" defaultValue={lead.source_detail ?? ''} maxLength={200} error={errors.source_detail} />
        <Field label={TIER_FIELD_LABEL} name="tier" error={errors.tier}>
          <select id="tier" name="tier" defaultValue={lead.tier ?? ''}>
            <option value="">{NO_TIER_LABEL}</option>
            {TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {tierLabel(tier)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status" name="status" error={errors.status} hint="Set, won and opted out are reached by booking, closing and opting out.">
          <select id="status" name="status" defaultValue={lead.status}>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status as LeadStatus] ?? status}
              </option>
            ))}
          </select>
        </Field>
        {owners ? (
          <>
            <Field label="Setter" name="setterId" error={errors.setterId}>
              <select id="setterId" name="setterId" defaultValue={lead.setter_id ?? ''}>
                <option value="">No setter</option>
                {owners.setters.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Closer" name="closerId" error={errors.closerId}>
              <select id="closerId" name="closerId" defaultValue={lead.closer_id ?? ''}>
                <option value="">No closer</option>
                {owners.closers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : null}
      </div>
      <Field label="Lead notes" name="lead-notes" error={errors.notes}>
        <textarea id="lead-notes" name="notes" defaultValue={lead.notes ?? ''} maxLength={4000} rows={3} />
      </Field>
      <div>
        <SubmitButton>Save details</SubmitButton>
      </div>
    </form>
  );
}

// ---------- log attempt ----------

export function AttemptForm({
  leadId,
  conversationMinSeconds,
  connectCap,
}: {
  leadId: number;
  conversationMinSeconds: number;
  /** Set when the signed-in rep's ramp cap on connects is reached today: a call that connected cannot be logged. */
  connectCap?: string | null;
}) {
  const [state, action] = useActionState(logAttemptAction, initialState);
  const [channel, setChannel] = useState<AttemptChannel>('call');
  const errors = state.errors ?? {};
  const outcomes = OUTCOMES_BY_CHANNEL[channel];
  return (
    <form action={action} className="form form-wide" data-form="attempt" onReset={() => setChannel('call')}>
      <FormMessage state={state} />
      {connectCap ? (
        <p className="notice notice-bad" role="status" data-testid="cap-connects">
          {connectCap} A dial that did not connect, a message or an opt-out can still be logged.
        </p>
      ) : null}
      <input type="hidden" name="leadId" value={leadId} />
      <div className="form-grid">
        <Field label="Channel" name="channel" error={errors.channel}>
          <select id="channel" name="channel" value={channel} onChange={(event) => setChannel(event.target.value as AttemptChannel)}>
            {ATTEMPT_CHANNELS.map((value) => (
              <option key={value} value={value}>
                {CHANNEL_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Outcome"
          name="outcome"
          error={errors.outcome}
          hint={channel === 'call' ? 'A double dial is one attempt.' : undefined}
        >
          {/* The key resets the choice when the channel changes. */}
          <select id="outcome" name="outcome" key={channel} defaultValue={outcomes[0]}>
            {outcomes.map((value) => (
              <option key={value} value={value}>
                {OUTCOME_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        {channel === 'call' ? (
          <>
            <Field label="Minutes" name="minutes" type="number" min={0} max={600} defaultValue={0} inputMode="numeric" error={errors.minutes} />
            <Field
              label="Seconds"
              name="seconds"
              type="number"
              min={0}
              max={59}
              defaultValue={0}
              inputMode="numeric"
              error={errors.seconds}
              hint={`A call of ${conversationMinSeconds} seconds or more is logged as a conversation.`}
            />
          </>
        ) : null}
      </div>
      <Field label="Attempt note" name="attempt-note" error={errors.note}>
        <textarea id="attempt-note" name="note" maxLength={2000} rows={2} />
      </Field>
      <div>
        <SubmitButton pendingLabel="Logging">Log attempt</SubmitButton>
      </div>
    </form>
  );
}

// ---------- qualification ----------

export type QualificationValues = QualificationTests & { deal_breaker: string | null; notes: string | null };

const TEST_QUESTIONS: Record<(typeof QUALIFICATION_TESTS)[number], string> = {
  budget: 'Can they fund it on the next call?',
  authority: 'Do they decide alone, or will every decision maker attend?',
  need: 'A stated outcome and a real, unsolved obstacle?',
  timing: 'Do they want it solved as soon as possible?',
};

export function QualificationForm({ leadId, values }: { leadId: number; values: QualificationValues }) {
  const [state, action] = useActionState(saveQualificationAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide">
      <FormMessage state={state} />
      <input type="hidden" name="leadId" value={leadId} />
      <div className="form-grid">
        {QUALIFICATION_TESTS.map((test) => (
          <Field key={test} label={TEST_LABELS[test]} name={test} hint={TEST_QUESTIONS[test]} error={errors[test]}>
            <select id={test} name={test} defaultValue={values[test]}>
              <option value="unknown">Unknown</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </Field>
        ))}
      </div>
      <Field
        label="Deal breaker"
        name="deal_breaker"
        defaultValue={values.deal_breaker ?? ''}
        maxLength={1000}
        error={errors.deal_breaker}
        hint="Any condition of the offer this buyer cannot meet, and whether it is logistics or value. Leave empty when there is none."
      />
      <Field label="Qualification notes" name="qualification-notes" error={errors.notes}>
        <textarea id="qualification-notes" name="notes" defaultValue={values.notes ?? ''} maxLength={4000} rows={3} />
      </Field>
      <div>
        <SubmitButton>Save qualification</SubmitButton>
      </div>
    </form>
  );
}

// ---------- booking ----------

export function BookingForm({
  leadId,
  closers,
  defaultCloserId,
  defaultBookedBy,
  zone,
  maxDays,
  tests,
  canOverride,
  caps,
}: {
  leadId: number;
  closers: Person[];
  defaultCloserId: number | null;
  defaultBookedBy: 'setter' | 'buyer' | 'closer';
  zone: string;
  maxDays: number;
  tests: QualificationTests | null;
  canOverride: boolean;
  /** Set when a ramp cap blocks a booking today: for a booking credited to the setter, and for a closer's own booking. */
  caps?: { setter: string | null; closer: string | null };
}) {
  const [state, action] = useActionState(bookAppointmentAction, initialState);
  const [bookedBy, setBookedBy] = useState<'setter' | 'buyer' | 'closer'>(defaultBookedBy);
  const capMessage = bookedBy === 'setter' ? (caps?.setter ?? null) : bookedBy === 'closer' ? (caps?.closer ?? null) : null;
  const [when, setWhen] = useState('');
  const [decisionMakers, setDecisionMakers] = useState(false);
  const [override, setOverride] = useState(false);
  const errors = state.errors ?? {};

  // The same check the server runs, so the rep sees the answer before pressing Book.
  const check = useMemo(
    () =>
      when === ''
        ? null
        : validateBooking({
            scheduledAt: zonedToUtc(when, zone),
            now: new Date(),
            zone,
            maxDays,
            qualification: tests,
            decisionMakersConfirmed: true,
            canOverride,
            override,
          }),
    [when, zone, maxDays, tests, canOverride, override],
  );
  const timeErrors = check?.errors.filter((issue) => !['tests_unknown', 'budget_no'].includes(issue.code)) ?? [];
  const beyondWindow = check?.daysOut != null && check.daysOut > maxDays;

  // React resets a form after its action runs: a select goes back to its first option and a tick box
  // is cleared, whatever the state says. The state follows, so what is on screen is what will be sent.
  const onReset = () => {
    setBookedBy(defaultBookedBy);
    setDecisionMakers(false);
    setOverride(false);
  };
  return (
    <form action={action} className="form form-wide" onReset={onReset}>
      <FormMessage state={state} />
      <input type="hidden" name="leadId" value={leadId} />
      <div className="form-grid">
        <Field label="Book with closer" name="booking-closer" error={errors.closerId}>
          <select id="booking-closer" name="closerId" defaultValue={defaultCloserId ?? ''} required>
            <option value="">Choose a closer</option>
            {closers.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Appointment time"
          name="scheduledAt"
          error={errors.scheduledAt}
          hint={`In the team's time zone (${zone}). Offer today or tomorrow; never more than ${maxDays} days out.`}
        >
          <input
            id="scheduledAt"
            name="scheduledAt"
            type="datetime-local"
            required
            value={when}
            onChange={(event) => setWhen(event.target.value)}
          />
        </Field>
        <Field label="Booked by" name="bookedBy" error={errors.bookedBy}>
          {/* Uncontrolled, so a form reset puts it back on its default; the state only mirrors it for the cap notice. */}
          <select id="bookedBy" name="bookedBy" defaultValue={defaultBookedBy} onChange={(event) => setBookedBy(event.target.value as 'setter' | 'buyer' | 'closer')}>
            <option value="setter">Setter</option>
            <option value="buyer">Buyer (booked it themselves)</option>
            <option value="closer">Closer</option>
          </select>
        </Field>
      </div>
      {timeErrors.map((issue) => (
        <p key={issue.code} className="notice notice-bad" role="alert">
          {issue.message}
        </p>
      ))}
      {check?.warnings
        .filter((issue) => issue.code !== 'test_not_met')
        .map((issue) => (
          <p key={issue.code} className="notice notice-warn">
            {issue.message}
          </p>
        ))}
      <div className={errors.decisionMakers ? 'field field-invalid' : 'field'}>
        <div className="check">
          <input
            type="checkbox"
            id="decisionMakers"
            name="decisionMakers"
            checked={decisionMakers}
            onChange={(event) => setDecisionMakers(event.target.checked)}
          />
          <label htmlFor="decisionMakers">Every decision maker will attend</label>
        </div>
        {errors.decisionMakers ? (
          <p className="field-error" role="alert">
            {errors.decisionMakers}
          </p>
        ) : null}
      </div>
      {canOverride && beyondWindow ? (
        <div className="check">
          <input type="checkbox" id="override" name="override" checked={override} onChange={(event) => setOverride(event.target.checked)} />
          <label htmlFor="override">Override the {maxDays}-day booking limit for this appointment</label>
        </div>
      ) : null}
      {errors.qualification ? (
        <p className="field-error" role="alert">
          {errors.qualification}
        </p>
      ) : null}
      {capMessage ? (
        <p className="notice notice-bad" role="status" data-testid="cap-booking">
          {capMessage}
        </p>
      ) : null}
      <div>
        <SubmitButton pendingLabel="Booking" disabled={Boolean(capMessage)}>
          Book appointment
        </SubmitButton>
      </div>
    </form>
  );
}

// ---------- messages ----------

export function MarkSentForm({
  leadId,
  templateKey,
  appointmentId,
  label,
}: {
  leadId: number;
  templateKey: string;
  appointmentId?: number | null;
  /** What the button marks, for example "Day 1 text". */
  label: string;
}) {
  const [state, action] = useActionState(markMessageSentAction, initialState);
  return (
    <form action={action} className="row">
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="templateKey" value={templateKey} />
      <input type="hidden" name="appointmentId" value={appointmentId ?? ''} />
      <SubmitButton variant="secondary" small>
        Mark {label.toLowerCase()} as sent
      </SubmitButton>
      {state.message && !state.ok ? <FormMessage state={state} /> : null}
    </form>
  );
}

// ---------- opt-out ----------

export function OptOutForm({ leadId }: { leadId: number }) {
  const [state, action] = useActionState(optOutAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form">
      <FormMessage state={state} />
      <input type="hidden" name="leadId" value={leadId} />
      <CheckField
        label="I confirm this lead asked not to be contacted, or must not be contacted"
        name="confirm"
        hint="The lead leaves every queue, any appointment in the calendar is cancelled, and no more attempts or messages can be logged."
      />
      {errors.confirm ? (
        <p className="field-error" role="alert">
          {errors.confirm}
        </p>
      ) : null}
      <div>
        <SubmitButton variant="danger">Mark opted out</SubmitButton>
      </div>
    </form>
  );
}

// ---------- reversing an opt-out ----------

/** A manager or top management reverses an opt-out, with a reason and a confirmation. */
export function ReverseOptOutForm({ leadId }: { leadId: number }) {
  const [state, action] = useActionState(reverseOptOutAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form" data-form="reverse-opt-out">
      <FormMessage state={state} />
      <input type="hidden" name="leadId" value={leadId} />
      <Field label="Reason for reversing the opt-out" name="reverse-reason" error={errors.reason} hint="Required. It is kept in the history with your name and the time.">
        <textarea id="reverse-reason" name="reason" rows={2} maxLength={1000} required />
      </Field>
      <CheckField
        label="I confirm the buyer asked to be contacted again"
        name="confirm"
        id="reverse-confirm"
        hint="The lead returns to the status it had before the opt-out. Appointments the opt-out cancelled stay cancelled."
      />
      {errors.confirm ? (
        <p className="field-error" role="alert">
          {errors.confirm}
        </p>
      ) : null}
      <div>
        <SubmitButton variant="secondary">Reverse the opt-out</SubmitButton>
      </div>
    </form>
  );
}

// ---------- test leads ----------

/** A manager or top management marks or unmarks a lead as a test. */
export function TestLeadForm({ leadId, isTest }: { leadId: number; isTest: boolean }) {
  const [state, action] = useActionState(setTestLeadAction, initialState);
  return (
    <form action={action} className="row" data-form="test-lead">
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="isTest" value={isTest ? 'false' : 'true'} />
      <SubmitButton variant="secondary" small>
        {isTest ? 'Remove the test mark' : 'Mark as a test lead'}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
