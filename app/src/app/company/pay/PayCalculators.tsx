'use client';

import { useState } from 'react';
import { FormMessage } from '@/components/FormMessage';
import { KeptSubmit, useKeptForm } from '@/components/KeptForm';
import type { CalcRow, PayCalculatorContent } from '@/lib/pay-content';
import type { PlanInputs, PlanText } from '@/lib/pay';
import { closerPay, formatMoney, formatShare, PLAN_TEXT_KEYS, readCloser, readSetter, readTiers, setterPay, tierPay, tierProblems } from '@/lib/pay';
import { savePayPlanAction } from './actions';

const RATE_FIELDS = ['fixedShare', 'showRate', 'closeRate'];
const EMPTY_TIER = { first: '', last: '', rate: '' };

const TEXT_LABELS: Record<keyof PlanText, string> = {
  role: 'Role named on the plan',
  effectiveFrom: 'Effective from',
  fixedFrequency: 'Fixed pay is paid (for example monthly)',
  variableFrequency: 'Variable pay is paid (for example monthly)',
  closedSaleMeans: 'Closed sale means',
  period: 'Period the target volume is stated for',
  selfGeneratedRate: 'Rate for a self-generated deal (closers)',
  cancellations: 'Cancellations and refunds: your rule',
  nextReview: 'Next review',
  managerName: 'Signed by (manager)',
};

function show(value: number | boolean | null, field: string): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value === null) return '–';
  return RATE_FIELDS.includes(field) ? formatShare(value) : formatMoney(value);
}

function Inputs({ title, rows, values, onChange, prefix }: { title: string; rows: CalcRow[]; values: Record<string, string>; onChange: (field: string, value: string) => void; prefix: string }) {
  return (
    <div className="table-wrap">
      <table className="table table-form">
        <caption>{title}</caption>
        <thead><tr><th scope="col">Cell</th><th scope="col">Input</th><th scope="col">Your figure</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.cell}>
              <td>{row.cell}</td>
              <td><label htmlFor={`${prefix}-${row.field}`}>{row.label}</label></td>
              <td>
                <input id={`${prefix}-${row.field}`} className="small-input" inputMode="decimal" maxLength={40} value={values[row.field] ?? ''} onChange={(event) => onChange(row.field, event.target.value)}
                  placeholder={RATE_FIELDS.includes(row.field) ? '% or a/b' : ''} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Results({ title, rows, results }: { title: string; rows: CalcRow[]; results: Record<string, number | boolean | null> }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <caption>{title}</caption>
        <thead><tr><th scope="col">Cell</th><th scope="col">Result</th><th scope="col">Formula</th><th scope="col">Value</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.cell}>
              <td>{row.cell}</td>
              <td>{row.label}</td>
              <td><code>{row.formula}</code></td>
              <td className="num" data-result={row.cell}>{show(results[row.field] ?? null, row.field)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The three calculators of chapter 08 and the form that saves them as a named plan. Labels and formulas are the playbook's, passed in from the server. */
export function PayCalculators({ content, initial, planId, planName }: { content: PayCalculatorContent; initial: PlanInputs; planId: number | null; planName: string }) {
  const [plan, setPlan] = useState<PlanInputs>(initial);
  const { state, onSubmit, pending } = useKeptForm(savePayPlanAction);
  const closer = closerPay(readCloser(plan.closer));
  const setter = setterPay(readSetter(plan.setter));
  const tierInputs = readTiers(plan);
  const tiers = tierPay(tierInputs);
  const problems = tierProblems(tierInputs.tiers);
  const cells = content.tierCells;
  const setTier = (index: number, key: 'first' | 'last' | 'rate', value: string) => setPlan((p) => ({ ...p, tiers: p.tiers.map((tier, i) => (i === index ? { ...tier, [key]: value } : tier)) }));
  // Row sums follow the typed rows, including blank ones, so the table lines up.
  const rowFigures = plan.tiers.map((tier) => tierPay({ ...readTiers({ ...plan, tiers: [tier] }) }).rows[0] ?? { sales: 0, payout: null });
  const loadCloser = () => setPlan((p) => ({ ...p, closer: { ...p.closer, ...Object.fromEntries(content.closerInputs.map((row) => [row.field, row.illustration ?? ''])) } }));
  const loadTiers = () => setPlan((p) => ({ ...p, tiers: content.tierIllustration.map((tier) => ({ ...tier })), tierSales: content.tierIllustrationSales ?? '', tierFlatRate: content.tierIllustrationFlatRate ?? '' }));

  return (
    <div className="stack">
      <section aria-labelledby="closer-title" data-calculator="closer">
        <h2 id="closer-title" className="section-title">Closer calculator</h2>
        <p className="muted">Enter your own figures. A share or a rate can be typed as a percentage (50%) or as a fraction (6/9).</p>
        <p><button type="button" className="button button-secondary button-small" onClick={loadCloser}>Load the source&apos;s illustration (closer)</button> <span className="muted">The source&apos;s illustrative values, not benchmarks. Replace every one with your own figure.</span></p>
        <Inputs title="Closer: inputs" rows={content.closerInputs} values={plan.closer} prefix="closer" onChange={(f, v) => setPlan((p) => ({ ...p, closer: { ...p.closer, [f]: v } }))} />
        <Results title="Closer: formulas" rows={content.closerResults} results={closer} />
      </section>

      <section aria-labelledby="setter-title" data-calculator="setter">
        <h2 id="setter-title" className="section-title">Setter calculator</h2>
        <p className="muted">The playbook gives the setter no illustrative inputs: every figure is your own.</p>
        <Inputs title="Setter: inputs" rows={content.setterInputs} values={plan.setter} prefix="setter" onChange={(f, v) => setPlan((p) => ({ ...p, setter: { ...p.setter, [f]: v } }))} />
        <Results title="Setter: formulas" rows={content.setterResults} results={setter} />
      </section>

      <section aria-labelledby="tier-title" data-calculator="tiers">
        <h2 id="tier-title" className="section-title">Tier calculator</h2>
        <p><button type="button" className="button button-secondary button-small" onClick={loadTiers}>Load the source&apos;s illustration (tiers)</button> <span className="muted">The source&apos;s illustration for a rep expected to close {content.tierIllustrationSales ?? ''} sales in the period. The fifth tier&apos;s rate is unclear in the source, so it is not loaded.</span></p>
        <div className="table-wrap">
          <table className="table table-form">
            <thead><tr>{content.tierHead.slice(1).map((head) => <th key={head} scope="col">{head}</th>)}<th scope="col" /></tr></thead>
            <tbody>
              {plan.tiers.map((tier, index) => (
                <tr key={index} data-tier={index + 1}>
                  <td>{index + 1}</td>
                  {(['first', 'last', 'rate'] as const).map((key) => (
                    <td key={key}><input className="small-input" inputMode="decimal" maxLength={40} aria-label={`Tier ${index + 1} ${key === 'rate' ? 'rate per sale' : `${key} sale`}`} value={tier[key]} onChange={(event) => setTier(index, key, event.target.value)} /></td>
                  ))}
                  <td className="num">{rowFigures[index].sales}</td>
                  <td className="num">{formatMoney(rowFigures[index].payout)}</td>
                  <td><button type="button" className="link-button" onClick={() => setPlan((p) => ({ ...p, tiers: p.tiers.filter((_, i) => i !== index) }))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p><button type="button" className="button button-quiet button-small" disabled={plan.tiers.length >= 12} onClick={() => setPlan((p) => ({ ...p, tiers: [...p.tiers, { ...EMPTY_TIER }] }))}>Add a tier</button></p>
        {problems.length > 0 ? <p className="notice notice-warn">{problems.join(' ')}</p> : null}
        <div className="form-grid">
          <div className="field"><label htmlFor="tier-sales">H2: Sales in the period</label><input id="tier-sales" className="small-input" inputMode="decimal" maxLength={40} value={plan.tierSales} onChange={(e) => setPlan((p) => ({ ...p, tierSales: e.target.value }))} /></div>
          <div className="field">
            <label htmlFor="tier-flat">H3: {cells.H3?.label ?? 'Flat rate per sale'}</label>
            <input id="tier-flat" className="small-input" inputMode="decimal" maxLength={40} value={plan.tierFlatRate} onChange={(e) => setPlan((p) => ({ ...p, tierFlatRate: e.target.value }))} />
            <p className="field-hint">
              <button type="button" className="link-button" disabled={closer.ratePerSale === null} onClick={() => setPlan((p) => ({ ...p, tierFlatRate: closer.ratePerSale === null ? p.tierFlatRate : String(Math.round(closer.ratePerSale * 100) / 100) }))}>Use the closer rate</button>{' '}
              <button type="button" className="link-button" disabled={setter.ratePerSale === null} onClick={() => setPlan((p) => ({ ...p, tierFlatRate: setter.ratePerSale === null ? p.tierFlatRate : String(Math.round(setter.ratePerSale * 100) / 100) }))}>Use the setter rate</button>
            </p>
          </div>
          <div className="field"><label htmlFor="tier-tolerance">H4: {cells.H4?.label ?? 'Tolerance'} (%)</label><input id="tier-tolerance" className="small-input" inputMode="decimal" maxLength={40} value={plan.tierTolerance} onChange={(e) => setPlan((p) => ({ ...p, tierTolerance: e.target.value }))} /><p className="field-hint">Your own figure: the playbook leaves it to set.</p></div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Cell</th><th scope="col">Result</th><th scope="col">Formula</th><th scope="col">Value</th></tr></thead>
            <tbody>
              <tr><td>F7</td><td>{cells.F7?.label}</td><td><code>{cells.F7?.formula}</code></td><td className="num" data-result="F7">{formatMoney(tiers.total)}</td></tr>
              <tr><td>F8</td><td>{cells.F8?.label}</td><td><code>{cells.F8?.formula}</code></td><td className="num" data-result="F8">{formatMoney(tiers.blended)}</td></tr>
              <tr><td>H5</td><td>{cells.H5?.label}</td><td><code>{cells.H5?.formula}</code></td><td className="num" data-result="H5">{formatShare(tiers.difference)}</td></tr>
              <tr><td>H6</td><td>{cells.H6?.label}</td><td><code>{cells.H6?.formula}</code></td><td className="num" data-result="H6">{tiers.withinTolerance === null ? 'Set a tolerance and a flat rate' : tiers.withinTolerance ? 'Met: the blend matches the flat rate' : 'Not met: the blend is outside the tolerance'}</td></tr>
            </tbody>
          </table>
        </div>
        <p className="muted">Run the check with the sales in the period set to expected volume. Then set it above and below to see what stronger and weaker months cost.</p>
      </section>

      <section aria-labelledby="save-title">
        <h2 id="save-title" className="section-title">{planId ? 'Save changes to this plan' : 'Save as a named plan'}</h2>
        <form onSubmit={onSubmit} className="form form-wide" data-form="save-plan">
          <FormMessage state={state} />
          <input type="hidden" name="id" value={planId ?? ''} />
          <input type="hidden" name="inputs" value={JSON.stringify(plan)} />
          <div className="form-grid">
            <div className={state.errors?.name ? 'field field-invalid' : 'field'}><label htmlFor="plan-name">Plan name</label><input id="plan-name" name="name" required maxLength={120} defaultValue={planName} /></div>
            <div className="field">
              <label htmlFor="plan-kind">This plan is for</label>
              <select id="plan-kind" value={plan.kind} onChange={(e) => setPlan((p) => ({ ...p, kind: e.target.value === 'setter' ? 'setter' : 'closer' }))}>
                <option value="closer">A closer (uses the closer calculator)</option>
                <option value="setter">A setter (uses the setter calculator)</option>
              </select>
            </div>
          </div>
          <p className="muted">The lines below fill the rest of the playbook&apos;s one-page plan. Leave any empty and it stays as a blank to complete by hand.</p>
          <div className="form-grid">
            {PLAN_TEXT_KEYS.map((key) => (
              <div className="field" key={key}><label htmlFor={`text-${key}`}>{TEXT_LABELS[key]}</label><input id={`text-${key}`} maxLength={600} value={plan.text[key]} onChange={(e) => setPlan((p) => ({ ...p, text: { ...p.text, [key]: e.target.value } }))} /></div>
            ))}
          </div>
          <div><KeptSubmit pending={pending}>Save plan</KeptSubmit></div>
        </form>
      </section>
    </div>
  );
}
