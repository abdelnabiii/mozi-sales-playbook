'use client';

import type { ReactNode } from 'react';
import { useActionState } from 'react';
import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { savePlaceholdersAction, saveRulesAction } from './actions';

export function PlaceholdersForm({
  items,
}: {
  items: { key: string; field: string; help: string; value: string }[];
}) {
  const [state, action] = useActionState(savePlaceholdersAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide">
      <FormMessage state={state} />
      <div className="form-grid">
        {items.map((item) => (
          <Field
            key={item.key}
            label={`[${item.key}]`}
            name={item.field}
            defaultValue={item.value}
            maxLength={200}
            hint={item.help}
            error={errors[item.field]}
          />
        ))}
      </div>
      <div>
        <SubmitButton>Save placeholders</SubmitButton>
      </div>
    </form>
  );
}

export type RulesValues = {
  callsPerDay: string;
  emailDays: string;
  textDays: string;
  textOnOptIn: boolean;
  bookingMaxDays: string;
  conversationMinSeconds: string;
  pipelineDays: string;
  timezone: string;
};

/** "Default 4" plus the label every source-team default carries. */
function SourceDefault({ value, children }: { value: string; children?: ReactNode }) {
  return (
    <>
      {children} Default {value} <span className="source-figure">{"source team's figure"}</span>
    </>
  );
}

export function RulesForm({ values, defaults }: { values: RulesValues; defaults: RulesValues }) {
  const [state, action] = useActionState(saveRulesAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide">
      <FormMessage state={state} />
      <h3>Contact cadence for a new lead</h3>
      <div className="form-grid">
        <Field
          label="Call attempts per day"
          name="callsPerDay"
          defaultValue={values.callsPerDay}
          required
          error={errors.callsPerDay}
          hint={<SourceDefault value={defaults.callsPerDay}>One number per day, separated by commas.</SourceDefault>}
        />
        <Field
          label="Email on days"
          name="emailDays"
          defaultValue={values.emailDays}
          error={errors.emailDays}
          hint={<SourceDefault value={defaults.emailDays}>Day numbers, separated by commas.</SourceDefault>}
        />
        <Field
          label="Text on days"
          name="textDays"
          defaultValue={values.textDays}
          error={errors.textDays}
          hint={<SourceDefault value={defaults.textDays}>Day numbers, separated by commas.</SourceDefault>}
        />
      </div>
      <CheckField
        label="Send one text as soon as the lead opts in"
        name="textOnOptIn"
        defaultChecked={values.textOnOptIn}
        hint={<SourceDefault value={defaults.textOnOptIn ? 'on' : 'off'} />}
      />

      <h3>Numbers</h3>
      <div className="form-grid">
        <Field
          label="Booking window (days)"
          name="bookingMaxDays"
          type="number"
          min={0}
          max={60}
          defaultValue={values.bookingMaxDays}
          required
          error={errors.bookingMaxDays}
          hint={
            <SourceDefault value={defaults.bookingMaxDays}>
              Appointments further ahead than this need a manager.
            </SourceDefault>
          }
        />
        <Field
          label="A conversation is a call of at least (seconds)"
          name="conversationMinSeconds"
          type="number"
          min={1}
          max={3600}
          defaultValue={values.conversationMinSeconds}
          required
          error={errors.conversationMinSeconds}
          hint={<SourceDefault value={defaults.conversationMinSeconds} />}
        />
        <Field
          label="Pipeline look-back (days)"
          name="pipelineDays"
          type="number"
          min={1}
          max={730}
          defaultValue={values.pipelineDays}
          required
          error={errors.pipelineDays}
          hint={
            <SourceDefault value={defaults.pipelineDays}>How far back the closer&apos;s pipeline list goes.</SourceDefault>
          }
        />
      </div>

      <h3>Time zone</h3>
      <Field
        label="Team time zone"
        name="timezone"
        defaultValue={values.timezone}
        required
        error={errors.timezone}
        hint="An IANA name such as Europe/London. Dates are stored in UTC and shown in this zone. Default UTC."
      />
      <div>
        <SubmitButton>Save rules</SubmitButton>
      </div>
    </form>
  );
}
