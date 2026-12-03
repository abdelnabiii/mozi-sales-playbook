import type { AppointmentStatus, Outcome } from '@/lib/appointments';
import { APPOINTMENT_STATUS_LABELS, OUTCOME_TAG_LABELS } from '@/lib/appointments';
import type { AuditRow } from '@/lib/audit';
import { AUDIT_ACTION_LABELS } from '@/lib/audit';
import type { LeadStatus } from '@/lib/leads';
import { STATUS_LABELS } from '@/lib/leads';
import { formatDateTime } from '@/lib/time';

type State = Record<string, unknown> | null;

const callState = (state: State): string => {
  if (!state) return '';
  const status = APPOINTMENT_STATUS_LABELS[state.status as AppointmentStatus] ?? String(state.status ?? '');
  const outcome = state.outcome ? (OUTCOME_TAG_LABELS[state.outcome as Outcome] ?? String(state.outcome)) : 'no outcome';
  return state.status === 'held' ? `${status}, ${outcome.toLowerCase()}` : status;
};
const leadStatus = (state: State): string => (state?.status ? (STATUS_LABELS[state.status as LeadStatus] ?? String(state.status)) : '');

/** What changed, in words, from the before and after stored with the entry. */
function describe(row: AuditRow): { change: string; notes: string[] } {
  const before = row.before;
  const after = row.after;
  const notes: string[] = [];
  if (row.action === 'correct_outcome') {
    if (before && 'sale' in before && after && after.sale === null) notes.push('Sale removed');
    if (after?.sale) notes.push('Sale created');
    if (Array.isArray(after?.follow_ups_cancelled) && after.follow_ups_cancelled.length > 0) notes.push('Follow-up cancelled');
    if (after?.follow_up_booked) notes.push('Follow-up booked');
    if (before?.lead_status !== after?.lead_status && after?.lead_status) {
      notes.push(`Lead: ${STATUS_LABELS[before?.lead_status as LeadStatus] ?? before?.lead_status} to ${STATUS_LABELS[after.lead_status as LeadStatus] ?? after.lead_status}`);
    }
    return { change: `${callState(before)} changed to ${callState(after).toLowerCase()}`, notes };
  }
  if (row.action === 'reverse_opt_out') return { change: `${leadStatus(before)} changed to ${leadStatus(after).toLowerCase()}; the lead may be contacted again`, notes };
  if (row.action === 'ramp_cap_override') return { change: `Cap lifted for ${String(after?.day ?? 'the day')}`, notes };
  return { change: '', notes };
}

/** The audit history of one record: who, when, what it was, what it became, and the reason. Newest first. */
export function AuditHistory({ rows, zone, empty }: { rows: AuditRow[]; zone: string; empty?: string }) {
  if (rows.length === 0) return empty ? <p className="muted">{empty}</p> : null;
  return (
    <ol className="timeline" data-testid="audit-history">
      {rows.map((row) => {
        const { change, notes } = describe(row);
        return (
          <li key={row.id} data-audit-action={row.action}>
            <span className="timeline-when">{formatDateTime(row.at, zone)}</span>
            <span className="timeline-what">
              <strong>{AUDIT_ACTION_LABELS[row.action] ?? row.action}</strong>
              <span className="muted"> · {row.actor_name ?? 'someone no longer on the team'}</span>
              {change ? <span className="timeline-detail">{change}.{notes.length > 0 ? ` ${notes.join('. ')}.` : ''}</span> : null}
              {row.reason ? <span className="timeline-detail">Reason: {row.reason}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
