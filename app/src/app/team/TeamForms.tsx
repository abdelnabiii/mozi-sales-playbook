'use client';

import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { KeptSubmit, useKeptForm } from '@/components/KeptForm';
import { clearGateAction, createOneToOneAction, overrideCapAction, saveManagerChecklistAction, savePipelineReviewAction } from './actions';

type Person = { id: number; name: string };

/** Mark one ramp gate cleared, with an optional note. */
export function ClearGateForm({ repId, track, gate }: { repId: number; track: string; gate: string }) {
  const { state, onSubmit, pending } = useKeptForm(clearGateAction);
  const id = `note-${track}-${gate}`;
  return (
    <form onSubmit={onSubmit} className="inline-form" data-form={`clear-${track}-${gate}`}>
      <input type="hidden" name="rep_id" value={repId} />
      <input type="hidden" name="track" value={track} />
      <input type="hidden" name="gate" value={gate} />
      <div className="field">
        <label htmlFor={id}>Note (optional)</label>
        <input id={id} name="note" maxLength={500} />
      </div>
      <KeptSubmit pending={pending} small>Mark gate cleared</KeptSubmit>
      <FormMessage state={state} />
    </form>
  );
}

/** The three questions for one stalled deal, with an owner and a due date. The question wording comes from the playbook. */
export function PipelineReviewForm({ leadId, formKey, questions, owners, defaultOwner, today }: { leadId: number; formKey: string; questions: string[]; owners: Person[]; defaultOwner: number | null; today: string }) {
  const { state, onSubmit, pending } = useKeptForm(savePipelineReviewAction);
  const errors = state.errors ?? {};
  const names = ['what_happened', 'last_contact', 'next_step'];
  return (
    <form onSubmit={onSubmit} className="form form-wide review-form" data-form="pipeline-review">
      <FormMessage state={state} />
      <input type="hidden" name="lead_id" value={leadId} />
      {names.map((name, i) => (
        <div className={errors[name] ? 'field field-invalid' : 'field'} key={name}>
          <label htmlFor={`${name}-${formKey}`}>{questions[i] ?? name.replace(/_/g, ' ')}</label>
          <input id={`${name}-${formKey}`} name={name} maxLength={name === 'last_contact' ? 500 : 1000} required={name === 'next_step'} />
          {errors[name] ? <p className="field-error" role="alert">{errors[name]}</p> : null}
        </div>
      ))}
      <div className="form-grid">
        <div className={errors.owner_id ? 'field field-invalid' : 'field'}>
          <label htmlFor={`owner-${formKey}`}>Owner</label>
          <select id={`owner-${formKey}`} name="owner_id" defaultValue={defaultOwner ?? ''} required>
            <option value="">Choose</option>
            {owners.map((owner) => (
              <option key={owner.id} value={owner.id}>{owner.name}</option>
            ))}
          </select>
          {errors.owner_id ? <p className="field-error" role="alert">{errors.owner_id}</p> : null}
        </div>
        <div className={errors.due_date ? 'field field-invalid' : 'field'}>
          <label htmlFor={`due-${formKey}`}>Due date</label>
          <input id={`due-${formKey}`} name="due_date" type="date" min={today} required />
          {errors.due_date ? <p className="field-error" role="alert">{errors.due_date}</p> : null}
        </div>
      </div>
      <div>
        <KeptSubmit pending={pending} small>Save review</KeptSubmit>
      </div>
    </form>
  );
}

export type ManagerCheckRow = { key: string; block: string; itemHtml: string; checked: boolean; live: string | null };

/** The manager's checklist: items from the playbook, ticks saved for this manager and day. */
export function ManagerChecklistForm({ day, rows }: { day: string; rows: ManagerCheckRow[] }) {
  const { state, onSubmit, pending } = useKeptForm(saveManagerChecklistAction);
  return (
    <form onSubmit={onSubmit} className="form form-wide" data-form="manager-checklist">
      <FormMessage state={state} />
      <input type="hidden" name="day" value={day} />
      <ul className="checklist">
        {rows.map((row, i) => (
          <li key={row.key}>
            {i === 0 || rows[i - 1].block !== row.block ? <div className="muted">{row.block}</div> : null}
            <div className="check">
              <input type="checkbox" id={`tick-${row.key}`} name={`tick_${row.key}`} defaultChecked={row.checked} />
              <label htmlFor={`tick-${row.key}`} dangerouslySetInnerHTML={{ __html: row.itemHtml }} />
              {row.live ? <span className="count" data-live={row.key}>{row.live}</span> : null}
            </div>
          </li>
        ))}
      </ul>
      <div>
        <KeptSubmit pending={pending}>Save checklist</KeptSubmit>
      </div>
    </form>
  );
}

/** Start the record for a one-to-one: the rep and the date. */
export function CreateOneToOneForm({ reps, today }: { reps: Person[]; today: string }) {
  const { state, onSubmit, pending } = useKeptForm(createOneToOneAction);
  const errors = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="form form-wide" data-form="create-one-to-one">
      <FormMessage state={state} />
      <div className="form-grid">
        <Field label="Rep" name="rep_id" error={errors.rep_id}>
          <select id="rep_id" name="rep_id" required defaultValue="">
            <option value="">Choose</option>
            {reps.map((rep) => (
              <option key={rep.id} value={rep.id}>{rep.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Meeting date" name="meeting_date" type="date" defaultValue={today} required error={errors.meeting_date} />
      </div>
      <div>
        <KeptSubmit pending={pending}>Create one-to-one</KeptSubmit>
      </div>
    </form>
  );
}

/** Lift one rep's ramp caps for today, with a reason. The override is recorded in the audit log. */
export function CapOverrideForm({ repId }: { repId: number }) {
  const { state, onSubmit, pending } = useKeptForm(overrideCapAction);
  const errors = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="inline-form" data-form="cap-override">
      <input type="hidden" name="rep_id" value={repId} />
      <div className={errors.reason ? 'field field-invalid' : 'field'}>
        <label htmlFor="cap-override-reason">Reason for lifting the cap today</label>
        <input id="cap-override-reason" name="reason" maxLength={500} required />
        {errors.reason ? <p className="field-error" role="alert">{errors.reason}</p> : null}
      </div>
      <KeptSubmit pending={pending} small>Lift the cap for today</KeptSubmit>
      <FormMessage state={state} />
    </form>
  );
}
