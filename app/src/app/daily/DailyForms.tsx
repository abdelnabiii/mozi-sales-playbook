'use client';

import { useActionState } from 'react';
import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { saveChecklistAction, submitReportAction } from './actions';

export type ChecklistRow = { column: string; label: string; standardHtml: string; notesHtml: string; optional: boolean; checked: boolean };

/** Today's five items. Labels, standards and notes come from the playbook. */
export function ChecklistForm({ day, items }: { day: string; items: ChecklistRow[] }) {
  const [state, action] = useActionState(saveChecklistAction, initialState);
  return (
    <form action={action} className="form form-wide" data-form="checklist">
      <FormMessage state={state} />
      <input type="hidden" name="day" value={day} />
      <ul className="checklist">
        {items.map((item) => (
          <li key={item.column}>
            <div className="check">
              <input type="checkbox" id={`check-${item.column}`} name={item.column} defaultChecked={item.checked} />
              <label htmlFor={`check-${item.column}`}>{item.label}</label>
              {item.optional ? (
                <span className="source-figure">{"optional: the source team's practice"}</span>
              ) : null}
            </div>
            <div className="checklist-detail muted">
              <span dangerouslySetInnerHTML={{ __html: item.standardHtml }} />{' '}
              {item.notesHtml ? <span dangerouslySetInnerHTML={{ __html: item.notesHtml }} /> : null}
            </div>
          </li>
        ))}
      </ul>
      <div>
        <SubmitButton>Save checklist</SubmitButton>
      </div>
    </form>
  );
}

export type ReportValues = {
  calls_scheduled: number;
  calls_held: number;
  sets_made: number;
  shows: number;
  closes: number;
  referrals_asked: number;
  referrals_received: number;
  notes_updated: boolean | null;
  messages_cleared: boolean | null;
  hardest_call_url: string | null;
  blockers: string | null;
  /** Typed by the rep. Null when left empty. */
  dial_minutes: number | null;
  outcome_closed: number | null;
  outcome_next_meeting: number | null;
  outcome_pipeline: number | null;
  outcome_opted_out: number | null;
};

/** The four outcome tags, as the playbook's form lists them: closed, next meeting booked, pipeline, opt-out. */
const OUTCOME_FIELDS = [
  ['outcome_closed', 'Tagged closed'],
  ['outcome_next_meeting', 'Tagged next meeting booked'],
  ['outcome_pipeline', 'Tagged pipeline'],
  ['outcome_opted_out', 'Tagged opt-out'],
] as const;

const NUMBERS = [
  ['calls_scheduled', 'Calls scheduled today'],
  ['calls_held', 'Calls held today'],
  ['sets_made', 'Sets made today'],
  ['shows', 'Shows today'],
  ['closes', 'Closes today'],
  ['referrals_asked', 'Referrals asked for'],
  ['referrals_received', 'Referrals received'],
] as const;

function YesNo({ name, legend, value, error }: { name: string; legend: string; value: boolean | null; error?: string }) {
  return (
    <fieldset className="fieldset">
      <legend>{legend}</legend>
      <div className="row">
        {(['yes', 'no'] as const).map((option) => (
          <div className="check" key={option}>
            <input type="radio" id={`${name}-${option}`} name={name} value={option} defaultChecked={value === null ? false : value === (option === 'yes')} required />
            <label htmlFor={`${name}-${option}`}>{option === 'yes' ? 'Yes' : 'No'}</label>
          </div>
        ))}
      </div>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** The end-of-day report. `values` are the saved report, or the numbers counted from today's records. */
export function ReportForm({ day, values, submitted, dialSuggestion }: { day: string; values: ReportValues; submitted: boolean; dialSuggestion: number }) {
  const [state, action] = useActionState(submitReportAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide" data-form="report">
      <FormMessage state={state} />
      <input type="hidden" name="day" value={day} />
      <div className="form-grid">
        {NUMBERS.map(([name, label]) => (
          <Field key={name} label={label} name={name} type="number" min={0} max={9999} defaultValue={values[name]} required error={errors[name]} />
        ))}
      </div>
      <fieldset className="fieldset" data-fieldset="outcomes">
        <legend>Outcomes by tag</legend>
        <p className="field-hint">Counted from the outcome you tagged on each of today&apos;s calls. Correct any that are wrong.</p>
        <div className="form-grid">
          {OUTCOME_FIELDS.map(([name, label]) => (
            <Field key={name} label={label} name={name} type="number" min={0} max={9999} defaultValue={values[name] ?? 0} required error={errors[name]} />
          ))}
        </div>
      </fieldset>
      <Field
        label="Dial time today, in minutes"
        name="dial_minutes"
        type="number"
        min={0}
        max={1440}
        defaultValue={values.dial_minutes ?? ''}
        error={errors.dial_minutes}
        hint={
          <span data-testid="dial-suggestion">
            Optional. Suggestion: {dialSuggestion} {dialSuggestion === 1 ? 'minute' : 'minutes'}, the summed length of the calls you logged today. It is a suggestion only: the time
            between calls is not logged, so type the time you really spent dialling.
          </span>
        }
      />
      <YesNo name="notes_updated" legend="Call notes updated for today's calls" value={values.notes_updated} error={errors.notes_updated} />
      <YesNo name="messages_cleared" legend="All buyer messages answered on every channel" value={values.messages_cleared} error={errors.messages_cleared} />
      <Field
        label="Link to the hardest call of the day"
        name="hardest_call_url"
        type="url"
        maxLength={2000}
        placeholder="https://"
        defaultValue={values.hardest_call_url ?? ''}
        error={errors.hardest_call_url}
        hint="Your manager uses it for training and one-to-ones."
      />
      <Field label="Blockers your manager should know about" name="blockers" error={errors.blockers}>
        <textarea id="blockers" name="blockers" rows={3} maxLength={4000} defaultValue={values.blockers ?? ''} />
      </Field>
      <div>
        <SubmitButton>{submitted ? 'Update report' : 'Submit report'}</SubmitButton>
      </div>
    </form>
  );
}
