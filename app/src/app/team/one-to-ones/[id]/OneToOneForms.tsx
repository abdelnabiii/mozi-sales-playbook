'use client';

import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { KeptSubmit, useKeptForm } from '@/components/KeptForm';
import { saveOneToOneAction, saveOneToOnePrepAction } from '../../actions';

export type PrepValues = { personal_note: string | null; last_focus_result: string | null; rep_calls: string | null };

/** Part A: what the rep fills in before the meeting. */
export function PrepForm({ id, values }: { id: number; values: PrepValues }) {
  const { state, onSubmit, pending } = useKeptForm(saveOneToOnePrepAction);
  const errors = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="form form-wide" data-form="one-to-one-prep">
      <FormMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <Field label="Anything personal I want my manager to know" name="personal_note" error={errors.personal_note}>
        <textarea id="personal_note" name="personal_note" rows={3} maxLength={2000} defaultValue={values.personal_note ?? ''} />
      </Field>
      <Field label="Last week's focus: what I actually did, and did the number move?" name="last_focus_result" error={errors.last_focus_result}>
        <textarea id="last_focus_result" name="last_focus_result" rows={3} maxLength={2000} defaultValue={values.last_focus_result ?? ''} />
      </Field>
      <Field label="Calls I want help with (one or two links, and what I want feedback on)" name="rep_calls" error={errors.rep_calls}>
        <textarea id="rep_calls" name="rep_calls" rows={3} maxLength={2000} defaultValue={values.rep_calls ?? ''} />
      </Field>
      <div>
        <KeptSubmit pending={pending}>Save my preparation</KeptSubmit>
      </div>
    </form>
  );
}

export type ActionItem = { owner: 'rep' | 'manager'; action: string; due: string | null };
export type ManagerValues = {
  meeting_date: string;
  data_notes: string | null;
  focus_metric: string | null;
  focus_behaviour: string | null;
  done_looks_like: string | null;
  expected_result: string | null;
  action_items: ActionItem[];
  status: string;
};

/** Parts B and C: the manager's side. One metric (a single choice) and one behaviour (a single line). */
export function ManagerForm({ id, values, metrics, repName }: { id: number; values: ManagerValues; metrics: { key: string; label: string }[]; repName: string }) {
  const { state, onSubmit, pending } = useKeptForm(saveOneToOneAction);
  const errors = state.errors ?? {};
  const rows = Array.from({ length: 4 }, (_, i) => values.action_items[i] ?? { owner: i % 2 === 0 ? 'rep' : 'manager', action: '', due: null });
  return (
    <form onSubmit={onSubmit} className="form form-wide" data-form="one-to-one-manager">
      <FormMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <Field label="Meeting date" name="meeting_date" type="date" defaultValue={values.meeting_date} required error={errors.meeting_date} />
      <Field label="Data: the gap at each funnel stage, and the calls I chose myself" name="data_notes" error={errors.data_notes}>
        <textarea id="data_notes" name="data_notes" rows={3} maxLength={4000} defaultValue={values.data_notes ?? ''} />
      </Field>
      <div className="form-grid">
        <Field label="This week's one metric" name="focus_metric" error={errors.focus_metric}>
          <select id="focus_metric" name="focus_metric" defaultValue={values.focus_metric ?? ''} required>
            <option value="">Choose one</option>
            {metrics.map((metric) => (
              <option key={metric.key} value={metric.key}>{metric.label}</option>
            ))}
          </select>
        </Field>
        <Field label="The one behaviour that moves it" name="focus_behaviour" maxLength={300} defaultValue={values.focus_behaviour ?? ''} required error={errors.focus_behaviour} hint="One thing, not ten." />
      </div>
      <Field label={'What "done" looks like'} name="done_looks_like" error={errors.done_looks_like}>
        <textarea id="done_looks_like" name="done_looks_like" rows={2} maxLength={2000} defaultValue={values.done_looks_like ?? ''} />
      </Field>
      <Field label="Result expected by next meeting" name="expected_result" maxLength={500} defaultValue={values.expected_result ?? ''} error={errors.expected_result} />
      <fieldset className="fieldset">
        <legend>Action items: owner, action and due date</legend>
        {rows.map((row, i) => (
          <div className="inline-form" key={i}>
            <div className="field small-input">
              <label htmlFor={`action_owner_${i}`}>Owner {i + 1}</label>
              <select id={`action_owner_${i}`} name={`action_owner_${i}`} defaultValue={row.owner}>
                <option value="rep">{repName}</option>
                <option value="manager">Manager</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor={`action_${i}`}>Action {i + 1}</label>
              <input id={`action_${i}`} name={`action_${i}`} maxLength={500} defaultValue={row.action} />
            </div>
            <div className={errors[`action_due_${i}`] ? 'field field-invalid small-input' : 'field small-input'}>
              <label htmlFor={`action_due_${i}`}>Due {i + 1}</label>
              <input id={`action_due_${i}`} name={`action_due_${i}`} type="date" defaultValue={row.due ?? ''} />
              {errors[`action_due_${i}`] ? <p className="field-error" role="alert">{errors[`action_due_${i}`]}</p> : null}
            </div>
          </div>
        ))}
      </fieldset>
      <CheckField label="The meeting has been held: mark this one-to-one completed" name="complete" defaultChecked={values.status === 'completed'} />
      <div>
        <KeptSubmit pending={pending}>Save one-to-one</KeptSubmit>
      </div>
    </form>
  );
}
