import type { ReactNode } from 'react';
import { Badge } from '@/components/Badge';
import { Md } from '@/components/Md';
import type { RampGateRow } from '@/lib/content-tables';
import type { GateStatus } from '@/lib/ramp';
import { CAP_KINDS, CAPS, GATES } from '@/lib/ramp';
import type { RepRamp } from '@/lib/team-data';
import { formatDate } from '@/lib/time';

export const GATE_STATUS_LABELS: Record<GateStatus, string> = { met: 'Figures met', not_met: 'Figures not met', not_enough_data: 'Not enough data' };
export const GATE_STATUS_TONES: Record<GateStatus, 'good' | 'bad' | 'neutral'> = { met: 'good', not_met: 'bad', not_enough_data: 'neutral' };

/** The playbook's name for a gate: the row of the chapter 09 table in the same position. */
export function gateLabel(rows: RampGateRow[], track: 'setter' | 'closer', gate: string): string {
  const index = (GATES[track] as readonly string[]).indexOf(gate);
  return rows[index]?.gate ?? gate.replace(/_/g, ' ');
}

/** Does this gate carry a cap the app enforces (setter gate 1, setter gate 2, closer gate 1)? */
export const isCappedGate = (track: string, gate: string): boolean => CAP_KINDS.some((kind) => CAPS[kind].track === track && CAPS[kind].gate === gate);

/**
 * One track's gates for a rep: the playbook's requirement and source figure, the figures from the
 * last completed week, whether a manager has cleared it, and the cap that goes with the gate: enforced
 * while the rep has an active ramp record there, shown as not enforced otherwise.
 * `action` renders the manager's form for a gate that is not cleared.
 */
export function GateList({ ramp, rows, zone, action }: { ramp: RepRamp; rows: RampGateRow[]; zone: string; action?: (gate: string, cleared: boolean, record: { active: boolean; capped: boolean }) => ReactNode }) {
  return (
    <div data-track={ramp.track}>
      {ramp.results.map((result, index) => {
        const row = rows[index];
        const cleared = ramp.cleared.find((c) => c.gate === result.gate);
        const current = ramp.current === result.gate;
        const active = ramp.active.includes(result.gate);
        const capped = isCappedGate(ramp.track, result.gate);
        return (
          <section key={result.gate} className={current ? 'gate gate-current' : 'gate'} data-gate={result.gate} data-cleared={cleared ? 'yes' : 'no'} data-status={result.status} data-active={active ? 'yes' : 'no'}>
            <h4>
              <Md text={row?.gate ?? result.gate} />
              {cleared ? <Badge tone="good">Cleared</Badge> : current ? <Badge tone="accent">Current gate</Badge> : null}
              {active ? <Badge tone="warn">Ramp record active</Badge> : null}
              <Badge tone={GATE_STATUS_TONES[result.status]}>{GATE_STATUS_LABELS[result.status]}</Badge>
            </h4>
            {row ? (
              <p className="muted">
                <Md text={row.requirement} />. <Md text={row.sourceFigure} /> <span className="source-figure">{"source team's figure"}</span>
              </p>
            ) : null}
            {result.checks.length > 0 ? (
              <ul>
                {result.checks.map((check) => (
                  <li key={check.label}>
                    {check.label}: <strong>{check.value}</strong> (needs {check.threshold})
                  </li>
                ))}
              </ul>
            ) : null}
            {result.missing.length > 0 && !cleared ? (
              <p>
                <strong>Missing:</strong> {result.missing.join(' ')}
              </p>
            ) : null}
            {(current || active) && result.cap && !cleared ? (
              <p className={active ? 'notice notice-warn' : 'muted'} data-testid="cap-guidance" data-cap-enforced={active ? 'yes' : 'no'}>
                Cap while at this gate: {result.cap}.{' '}
                {!capped
                  ? 'The app does not restrict leads by tier: the manager holds this one.'
                  : active
                    ? 'Enforced: this rep has an active ramp record at this gate, so the queue and the attempt and booking forms stop when the day reaches the cap.'
                    : 'Not enforced for this rep: there is no active ramp record at this gate. Start the ramp record to enforce the cap.'}
              </p>
            ) : null}
            {cleared ? (
              <p className="muted" data-testid="cleared-by">
                Cleared{cleared.cleared_at ? ` ${formatDate(cleared.cleared_at, zone)}` : ''}
                {cleared.cleared_by_name ? ` by ${cleared.cleared_by_name}` : ''}
                {cleared.note ? `: ${cleared.note}` : '.'}
              </p>
            ) : null}
            {action ? action(result.gate, Boolean(cleared), { active, capped }) : null}
          </section>
        );
      })}
    </div>
  );
}
