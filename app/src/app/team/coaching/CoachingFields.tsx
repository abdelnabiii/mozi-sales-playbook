import { Md } from '@/components/Md';
import type { CoachingTemplate } from '@/lib/content-tables';
import { COACHING_OUTCOMES, TARGET_CELLS } from '@/lib/training';

export type CoachingPlan = {
  id: number;
  rep_id: number;
  rep_name: string;
  manager_name: string | null;
  start_date: string;
  end_date: string;
  window_day: number | null;
  window_days: number | null;
  missed: string | null;
  required: string | null;
  actual_last_week: string | null;
  behaviour: string;
  evidence: string | null;
  targets: Record<string, Record<string, string>>;
  commitments: { script_readings?: string; role_plays?: string };
  check_ins: { week1?: { date?: string; on_track?: string; note?: string }; week2?: { date?: string; targets_met?: string } };
  outcome: string | null;
  extended_to: string | null;
};

const CELL_LABELS: Record<(typeof TARGET_CELLS)[number], string> = { w1_target: 'Week 1 target', w1_actual: 'Week 1 actual', w2_target: 'Week 2 target', w2_actual: 'Week 2 actual' };
const title = (text: string) => text.charAt(0) + text.slice(1).toLowerCase();

/**
 * The two-week coaching plan as fields, following the playbook's template (chapter 09). The
 * headings, target rows, commitments and outcomes are read from the template. `readOnly` is the
 * rep's own view.
 */
export function CoachingFields({
  template,
  plan,
  defaults,
  readOnly = false,
  counted,
}: {
  template: CoachingTemplate;
  plan?: CoachingPlan;
  defaults?: { start: string; end: string; missed?: string };
  readOnly?: boolean;
  /** Actuals counted from the records for the plan's weeks: row key, then cell. Offered where nothing is saved; a typed value always wins. */
  counted?: Record<string, Partial<Record<(typeof TARGET_CELLS)[number], string>>>;
}) {
  const ro = readOnly ? { disabled: true } : {};
  const checks = plan?.check_ins ?? {};
  return (
    <>
      <div className="form-grid">
        <div className="field"><label htmlFor="start_date">Start date</label><input id="start_date" name="start_date" type="date" required defaultValue={plan?.start_date ?? defaults?.start ?? ''} {...ro} /></div>
        <div className="field"><label htmlFor="end_date">End date</label><input id="end_date" name="end_date" type="date" required defaultValue={plan?.end_date ?? defaults?.end ?? ''} {...ro} /></div>
        <div className="field"><label htmlFor="window_day">Day of the performance window at start</label><input id="window_day" name="window_day" className="small-input" inputMode="numeric" maxLength={3} defaultValue={plan?.window_day ?? ''} {...ro} /></div>
        <div className="field"><label htmlFor="window_days">Days in the performance window</label><input id="window_days" name="window_days" className="small-input" inputMode="numeric" maxLength={3} defaultValue={plan?.window_days ?? ''} {...ro} /><p className="field-hint">Your own figure, as stated to the rep on day one.</p></div>
      </div>

      <h3>Why this plan</h3>
      <div className="field"><label htmlFor="missed">Gate or target missed</label><input id="missed" name="missed" maxLength={500} defaultValue={plan?.missed ?? defaults?.missed ?? ''} {...ro} /></div>
      <div className="form-grid">
        <div className="field"><label htmlFor="required">Required</label><input id="required" name="required" maxLength={200} defaultValue={plan?.required ?? ''} {...ro} /></div>
        <div className="field"><label htmlFor="actual_last_week">Actual last week</label><input id="actual_last_week" name="actual_last_week" maxLength={200} defaultValue={plan?.actual_last_week ?? ''} {...ro} /></div>
      </div>

      <h3>{title(template.behaviourLabel.replace(/\s*\(.*\)$/, ''))}</h3>
      <div className="field">
        <label htmlFor="behaviour">The one behaviour to change</label>
        <input id="behaviour" name="behaviour" required maxLength={400} defaultValue={plan?.behaviour ?? ''} {...ro} />
        <p className="field-hint">{/\((.*)\)$/.exec(template.behaviourLabel)?.[1] ?? 'Observable: what is seen or heard'}. One only.</p>
      </div>
      <div className="field"><label htmlFor="evidence">Evidence (call date and time stamp)</label><input id="evidence" name="evidence" maxLength={500} defaultValue={plan?.evidence ?? ''} {...ro} /></div>

      <h3>Targets</h3>
      <div className="table-wrap">
        <table className="table table-form">
          <thead><tr><th scope="col" />{TARGET_CELLS.map((cell) => <th key={cell} scope="col">{CELL_LABELS[cell]}</th>)}</tr></thead>
          <tbody>
            {template.targetRows.map((row) => (
              <tr key={row.key} data-target-row={row.key}>
                <th scope="row">{row.label}</th>
                {TARGET_CELLS.map((cell) => {
                  const saved = plan?.targets?.[row.key]?.[cell] ?? '';
                  const prefill = saved === '' ? (counted?.[row.key]?.[cell] ?? '') : '';
                  return (
                    <td key={cell}>
                      <input name={`${cell}_${row.key}`} className="small-input" maxLength={40} defaultValue={saved || prefill} aria-label={`${row.label}: ${CELL_LABELS[cell].toLowerCase()}`} data-prefilled={prefill !== '' ? 'yes' : 'no'} {...ro} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {counted ? (
        <p className="muted" data-testid="coaching-actuals-note">
          Week 1 and week 2 actuals are filled in from the records for the rows the app counts (connects, conversations, sets, show rate, closes from
          sets), once the week has started, and are saved with the plan. A figure you type is kept.
        </p>
      ) : null}

      <h3>Daily commitments</h3>
      <p className="muted">Rep: <Md text={template.repCommitment} /></p>
      <div className="form-grid">
        <div className="field"><label htmlFor="commit_script_readings">Rep: script readings per day</label><input id="commit_script_readings" name="commit_script_readings" className="small-input" maxLength={40} defaultValue={plan?.commitments?.script_readings ?? ''} {...ro} /></div>
        <div className="field"><label htmlFor="commit_role_plays">Rep: role-plays per day</label><input id="commit_role_plays" name="commit_role_plays" className="small-input" maxLength={40} defaultValue={plan?.commitments?.role_plays ?? ''} {...ro} /></div>
      </div>
      <p className="muted">Manager: <Md text={template.managerCommitment} /></p>

      <h3>Check-ins</h3>
      <div className="form-grid">
        <div className="field"><label htmlFor="week1_date">End of week 1</label><input id="week1_date" name="week1_date" type="date" defaultValue={checks.week1?.date ?? ''} {...ro} /></div>
        <div className="field">
          <label htmlFor="week1_on_track">On track?</label>
          <select id="week1_on_track" name="week1_on_track" defaultValue={checks.week1?.on_track ?? ''} {...ro}><option value="">Not yet</option><option value="yes">Yes</option><option value="no">No</option></select>
        </div>
        <div className="field"><label htmlFor="week1_note">Week 1 note</label><input id="week1_note" name="week1_note" maxLength={1000} defaultValue={checks.week1?.note ?? ''} {...ro} /></div>
        <div className="field"><label htmlFor="week2_date">End of week 2</label><input id="week2_date" name="week2_date" type="date" defaultValue={checks.week2?.date ?? ''} {...ro} /></div>
        <div className="field">
          <label htmlFor="week2_targets_met">Targets met?</label>
          <select id="week2_targets_met" name="week2_targets_met" defaultValue={checks.week2?.targets_met ?? ''} {...ro}><option value="">Not yet</option><option value="yes">Yes</option><option value="no">No</option></select>
        </div>
      </div>

      <h3>Outcome</h3>
      <fieldset className="fieldset">
        <legend>Outcome</legend>
        <div className="check"><input type="radio" id="outcome-none" name="outcome" value="" defaultChecked={!plan?.outcome} {...ro} /><label htmlFor="outcome-none">Plan still running</label></div>
        {COACHING_OUTCOMES.map((key, i) => (
          <div className="check" key={key}>
            <input type="radio" id={`outcome-${key}`} name="outcome" value={key} defaultChecked={plan?.outcome === key} {...ro} />
            <label htmlFor={`outcome-${key}`}><Md text={template.outcomes[i] ?? key} /></label>
          </div>
        ))}
      </fieldset>
      <div className="field"><label htmlFor="extended_to">Extended to (only for the exception)</label><input id="extended_to" name="extended_to" type="date" className="small-input" defaultValue={plan?.extended_to ?? ''} {...ro} /></div>
    </>
  );
}
