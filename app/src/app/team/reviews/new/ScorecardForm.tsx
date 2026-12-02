'use client';

import { useState } from 'react';
import { Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { KeptSubmit, useKeptForm } from '@/components/KeptForm';
import type { Score } from '@/lib/scorecard';
import { SCORE_LABELS, SCORES, weakestStage } from '@/lib/scorecard';
import { saveScorecardAction } from '../../actions';

export type CriterionRow = { key: string; stage: string; html: string };

/** The scorecard by script stage. Criteria come from the playbook; the weakest stage is worked out from the scores as they are chosen, and again on the server. */
export function ScorecardForm({ criteria, appointmentId, url, repId }: { criteria: CriterionRow[]; appointmentId: number | null; url: string; repId: number }) {
  const { state, onSubmit, pending } = useKeptForm(saveScorecardAction);
  const [scores, setScores] = useState<Record<string, Score>>({});
  const errors = state.errors ?? {};
  const weakest = weakestStage(criteria, scores);
  const stages = [...new Set(criteria.map((c) => c.stage))];
  return (
    <form onSubmit={onSubmit} className="form form-wide" data-form="scorecard">
      <FormMessage state={state} />
      <input type="hidden" name="appointment_id" value={appointmentId ?? ''} />
      <input type="hidden" name="recording_url" value={url} />
      <input type="hidden" name="rep_id" value={repId} />
      {stages.map((stage) => (
        <fieldset key={stage} className="fieldset" data-stage={stage}>
          <legend>{stage}</legend>
          {criteria.filter((c) => c.stage === stage).map((criterion) => (
            <div className="score-row" key={criterion.key} role="radiogroup" aria-labelledby={`c-${criterion.key}`}>
              <span id={`c-${criterion.key}`} dangerouslySetInnerHTML={{ __html: criterion.html }} />
              <div className="row">
                {SCORES.map((score) => (
                  <div className="check" key={score}>
                    <input
                      type="radio"
                      id={`score-${criterion.key}-${score}`}
                      name={`score_${criterion.key}`}
                      value={score}
                      checked={scores[criterion.key] === score}
                      onChange={() => setScores((current) => ({ ...current, [criterion.key]: score }))}
                    />
                    <label htmlFor={`score-${criterion.key}-${score}`}>{SCORE_LABELS[score]}</label>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
      ))}
      <p className="notice" role="status">
        Weakest stage: <strong data-testid="weakest-live">{weakest ?? 'score a line to see it'}</strong>
      </p>
      <Field label="One behaviour to change" name="behaviour" maxLength={300} required error={errors.behaviour} hint="One only. Name what can be seen or heard, not a judgement." />
      <Field label="Notes" name="notes" error={errors.notes}>
        <textarea id="notes" name="notes" rows={4} maxLength={4000} />
      </Field>
      <div>
        <KeptSubmit pending={pending}>Save scorecard</KeptSubmit>
      </div>
    </form>
  );
}
