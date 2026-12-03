'use client';

import { FormMessage } from '@/components/FormMessage';
import { KeptSubmit, useKeptForm } from '@/components/KeptForm';
import { saveBenchmarksAction, saveTargetsAction } from './actions';

export type TargetRow = { name: string; labelHtml: string; sourceHtml: string | null; unit: string; value: string; id: string };
export type ThresholdRow = { name: string; label: string; unit: string; value: string; defaultValue: string; sourceFigure: boolean };

function NumberCell({ row, error, decimal }: { row: { name: string; value: string; unit: string }; error?: string; decimal?: boolean }) {
  return (
    <td className={error ? 'field-invalid' : undefined}>
      <div className="row">
        <input id={row.name} name={row.name} className="small-input" inputMode={decimal ? 'decimal' : 'numeric'} defaultValue={row.value} aria-invalid={error ? true : undefined} />
        <span className="muted">{row.unit}</span>
      </div>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </td>
  );
}

/** Every target and threshold in one form. An empty target means none is set: nothing is invented. */
export function TargetsForm({ worksheet, other, thresholds, stalled, enforceCaps }: { worksheet: TargetRow[]; other: TargetRow[]; thresholds: ThresholdRow[]; stalled: { value: string; appDefault: number }; enforceCaps: boolean }) {
  const { state, onSubmit, pending } = useKeptForm(saveTargetsAction);
  const errors = state.errors ?? {};
  const targetTable = (rows: TargetRow[], caption: string, withSource: boolean) => (
    <div className="table-wrap">
      <table className="table table-form">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Stage or measure</th>
            <th scope="col">Your target</th>
            {withSource ? <th scope="col">Source team&apos;s figure</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} data-target={row.id}>
              <td><label htmlFor={row.name} dangerouslySetInnerHTML={{ __html: row.labelHtml }} /></td>
              <NumberCell row={row} error={errors[row.name]} decimal />
              {withSource ? (
                <td>
                  <span dangerouslySetInnerHTML={{ __html: row.sourceHtml ?? '' }} /> <span className="source-figure">{"source team's figure"}</span>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <form onSubmit={onSubmit} className="stack" data-form="targets">
      <FormMessage state={state} />
      <h2 className="section-title">Funnel targets worksheet</h2>
      {targetTable(worksheet, 'The stages and the source figures are read from playbook chapter 01. Leave a target empty until you have your own figure.', true)}
      <h2 className="section-title">Other dashboard targets</h2>
      {targetTable(other, 'Figures chapter 11 marks as a target that the worksheet does not list. None has a default.', false)}
      <h2 className="section-title">Ramp gate thresholds</h2>
      <div className="table-wrap">
        <table className="table table-form">
          <caption>What the ramp gates are judged against (playbook chapter 09). An empty threshold is not set, and its gate then shows as not enough data.</caption>
          <thead>
            <tr>
              <th scope="col">Threshold</th>
              <th scope="col">Value</th>
              <th scope="col">Default</th>
            </tr>
          </thead>
          <tbody>
            {thresholds.map((row) => (
              <tr key={row.name}>
                <td><label htmlFor={row.name}>{row.label}</label></td>
                <NumberCell row={row} error={errors[row.name]} />
                <td>
                  {row.sourceFigure ? (
                    <>
                      {row.defaultValue} <span className="source-figure">{"source team's figure"}</span>
                    </>
                  ) : (
                    <span className="muted">Empty: the source gives no figure</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="check" data-setting="ramp.enforce_caps">
        <input type="checkbox" id="ramp_enforce_caps" name="ramp_enforce_caps" defaultChecked={enforceCaps} />
        <label htmlFor="ramp_enforce_caps">Enforce the ramp gate caps</label>
        <span className="field-hint">
          When on, a rep with an active ramp record at a gate is stopped at that gate&apos;s cap for the day: connects a day (setter gate 1), sets a day (setter
          gate 2) and self-set appointments a day (closer gate 1). A manager or top management can lift the cap for one rep for one day. A rep with no ramp
          record is never capped.
        </span>
      </div>
      <h2 className="section-title">Pipeline inspection</h2>
      <div className={errors.pipeline_stalled_days ? 'field field-invalid' : 'field'}>
        <label htmlFor="pipeline_stalled_days">Days without contact before a lead is listed as forgotten</label>
        <input id="pipeline_stalled_days" name="pipeline_stalled_days" className="small-input" inputMode="numeric" defaultValue={stalled.value} />
        <p className="field-hint">
          The source gives no figure. While this is empty the list uses {stalled.appDefault} days, which is this app&apos;s own default and is labelled as such on the page.
        </p>
        {errors.pipeline_stalled_days ? <p className="field-error" role="alert">{errors.pipeline_stalled_days}</p> : null}
      </div>
      <div>
        <KeptSubmit pending={pending}>Save targets and thresholds</KeptSubmit>
      </div>
    </form>
  );
}

export type BenchmarkFormRow = { key: string; measureHtml: string; figureHtml: string; contextHtml: string; current: string | null; value: string };

/** One group of the master benchmark table, with "your figure" editable on every row. */
export function BenchmarkGroupForm({ group, rows }: { group: string; rows: BenchmarkFormRow[] }) {
  const { state, onSubmit, pending } = useKeptForm(saveBenchmarksAction);
  const errors = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="stack" data-form="benchmarks" data-group={group}>
      <input type="hidden" name="group" value={group} />
      <div className="table-wrap">
        <table className="table table-form">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Source team&apos;s figure</th>
              <th scope="col">Context</th>
              <th scope="col">Now in the app</th>
              <th scope="col">Your figure</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} data-benchmark={row.key}>
                <td><label htmlFor={`b_${row.key}`} dangerouslySetInnerHTML={{ __html: row.measureHtml }} /></td>
                <td dangerouslySetInnerHTML={{ __html: row.figureHtml }} />
                <td className="muted" dangerouslySetInnerHTML={{ __html: row.contextHtml }} />
                <td data-current>{row.current ?? ''}</td>
                <td className={errors[`b_${row.key}`] ? 'field-invalid' : undefined}>
                  <input id={`b_${row.key}`} name={`b_${row.key}`} maxLength={200} defaultValue={row.value} />
                  {errors[`b_${row.key}`] ? <p className="field-error" role="alert">{errors[`b_${row.key}`]}</p> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <KeptSubmit pending={pending} small>Save your figures: {group.toLowerCase()}</KeptSubmit>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
