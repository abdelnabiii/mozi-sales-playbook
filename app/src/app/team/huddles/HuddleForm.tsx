'use client';

import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { KeptSubmit, useKeptForm } from '@/components/KeptForm';
import { saveHuddleAction } from '../actions';

export type HuddleValues = {
  team: string;
  theme: string;
  shout_outs: { who: string; behaviour: string }[];
  customer_result: string;
  training_focus: string;
  role_play_notes: string;
  attendance: { user_id: number; name: string; present: boolean; reason: string }[];
};

/** Today's run sheet. `agenda` holds the playbook's four agenda items as HTML, in order. */
export function HuddleForm({ day, values, agenda, themeHint }: { day: string; values: HuddleValues; agenda: string[]; themeHint: string }) {
  const { state, onSubmit, pending } = useKeptForm(saveHuddleAction);
  const errors = state.errors ?? {};
  const shouts = Array.from({ length: 4 }, (_, i) => values.shout_outs[i] ?? { who: '', behaviour: '' });
  const legend = (i: number, fallback: string) => <legend dangerouslySetInnerHTML={{ __html: `${i + 1}. ${agenda[i] ?? fallback}` }} />;
  return (
    <form onSubmit={onSubmit} className="form form-wide" data-form="huddle">
      <FormMessage state={state} />
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="team" value={values.team} />
      <Field label="Day theme" name="theme" maxLength={200} defaultValue={values.theme} error={errors.theme} hint={themeHint} />
      <fieldset className="fieldset">
        {legend(0, 'Shout-outs')}
        <p className="field-hint">Name the person and the specific behaviour, not the result.</p>
        {shouts.map((shout, i) => (
          <div className="inline-form" key={i}>
            <div className="field small-input">
              <label htmlFor={`shout_who_${i}`}>Who {i + 1}</label>
              <input id={`shout_who_${i}`} name={`shout_who_${i}`} maxLength={120} defaultValue={shout.who} />
            </div>
            <div className={errors[`shout_behaviour_${i}`] ? 'field field-invalid' : 'field'}>
              <label htmlFor={`shout_behaviour_${i}`}>The specific behaviour {i + 1}</label>
              <input id={`shout_behaviour_${i}`} name={`shout_behaviour_${i}`} maxLength={500} defaultValue={shout.behaviour} />
              {errors[`shout_behaviour_${i}`] ? <p className="field-error" role="alert">{errors[`shout_behaviour_${i}`]}</p> : null}
            </div>
          </div>
        ))}
      </fieldset>
      <fieldset className="fieldset">
        {legend(1, 'Customer result')}
        <Field label="Customer result: who sold them and what changed" name="customer_result" error={errors.customer_result}>
          <textarea id="customer_result" name="customer_result" rows={2} maxLength={2000} defaultValue={values.customer_result} />
        </Field>
      </fieldset>
      <fieldset className="fieldset">
        {legend(2, 'Script training')}
        <Field label="Training focus: the one issue heard this week and the fix" name="training_focus" error={errors.training_focus}>
          <textarea id="training_focus" name="training_focus" rows={2} maxLength={2000} defaultValue={values.training_focus} />
        </Field>
      </fieldset>
      <fieldset className="fieldset">
        {legend(3, 'Role-play')}
        <Field label="Role-play notes: who practised, and why it matters" name="role_play_notes" error={errors.role_play_notes}>
          <textarea id="role_play_notes" name="role_play_notes" rows={2} maxLength={2000} defaultValue={values.role_play_notes} />
        </Field>
      </fieldset>
      <fieldset className="fieldset">
        <legend>Attendance</legend>
        {values.attendance.length === 0 ? <p className="muted">No reps report to you yet.</p> : null}
        {values.attendance.map((person) => (
          <div className="inline-form" key={person.user_id}>
            <div className="check">
              <input type="checkbox" id={`present_${person.user_id}`} name={`present_${person.user_id}`} defaultChecked={person.present} />
              <label htmlFor={`present_${person.user_id}`}>{person.name} attended</label>
            </div>
            <div className="field">
              <label htmlFor={`reason_${person.user_id}`}>If absent, the reason ({person.name})</label>
              <input id={`reason_${person.user_id}`} name={`reason_${person.user_id}`} maxLength={200} defaultValue={person.reason} />
            </div>
          </div>
        ))}
      </fieldset>
      <div>
        <KeptSubmit pending={pending}>Save huddle sheet</KeptSubmit>
      </div>
    </form>
  );
}
