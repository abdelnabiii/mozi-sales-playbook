'use client';

import { useState } from 'react';
import { hiringBudget, HIRING_BUDGET_DIVISOR } from '@/lib/hiring-budget';
import { formatMoney, parseAmount, parseRate } from '@/lib/pay';

/** The hiring budget of chapter 07, worked out as the figures are typed. Nothing is stored. */
export function HiringBudgetCalculator({ illustration }: { illustration: { grossProfitPerRep: string; productiveShare: string } | null }) {
  const [gross, setGross] = useState('');
  const [share, setShare] = useState('');
  const result = hiringBudget({ grossProfitPerRep: parseAmount(gross), productiveShare: parseRate(share) });
  return (
    <div className="stack" data-calculator="hiring-budget">
      {illustration ? (
        <p>
          <button type="button" className="button button-secondary button-small" onClick={() => { setGross(illustration.grossProfitPerRep); setShare(illustration.productiveShare); }}>
            Load the source&apos;s illustration
          </button>{' '}
          <span className="muted">The source describes these figures as made up. Replace them with your data.</span>
        </p>
      ) : null}
      <div className="form form-wide">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="gross">Gross profit per productive rep per year</label>
            <input id="gross" inputMode="decimal" maxLength={20} value={gross} onChange={(event) => setGross(event.target.value)} />
            <p className="field-hint">Gross profit, not revenue. One year only.</p>
          </div>
          <div className="field">
            <label htmlFor="share">Share of hires who become productive</label>
            <input id="share" inputMode="decimal" maxLength={20} value={share} onChange={(event) => setShare(event.target.value)} placeholder="% or a/b" />
            <p className="field-hint">A percentage (50%) or a fraction (5/10). This counts the hires who do not make it.</p>
          </div>
        </div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th scope="col">Line</th><th scope="col">Formula</th><th scope="col">Value</th></tr></thead>
          <tbody>
            <tr><td>Expected first-year gross profit per hire</td><td>gross profit per productive rep per year x share of hires who become productive</td><td className="num" data-result="expected">{formatMoney(result.expectedFirstYearGrossProfit)}</td></tr>
            <tr><td>Maximum spend to acquire one hire (the ceiling)</td><td>expected first-year gross profit per hire / {HIRING_BUDGET_DIVISOR}</td><td className="num" data-result="ceiling"><strong>{formatMoney(result.ceiling === null ? null : Math.round(result.ceiling))}</strong></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
