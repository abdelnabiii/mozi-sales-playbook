import Link from 'next/link';
import { Badge } from '@/components/Badge';
import { EmptyState } from '@/components/EmptyState';
import { GATE_STATUS_LABELS, GATE_STATUS_TONES, gateLabel, isCappedGate } from '@/components/GateList';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { rampGateRows } from '@/lib/content-tables';
import { deadlineStatus, RAMP_SETTINGS, rampCapsEnforced } from '@/lib/ramp';
import { getAllSettings, getTimezone } from '@/lib/settings';
import { chapterMarkdown, getRampThresholds, listReps, loadRamp } from '@/lib/team-data';
import { formatDate } from '@/lib/time';

export const metadata = { title: 'Ramp' };

export default async function RampPage() {
  const user = await requireRole('manager', 'exec');
  const now = new Date();
  const [zone, reps] = await Promise.all([getTimezone(), listReps(user)]);
  const [ramps, thresholds, settings] = await Promise.all([loadRamp(reps, zone, now), getRampThresholds(), getAllSettings()]);
  const enforce = rampCapsEnforced(settings);
  const deadlineDays = thresholds['ramp.setter_full_deadline_days'];
  const deadlineIsSource = deadlineDays !== null && String(deadlineDays) === RAMP_SETTINGS['ramp.setter_full_deadline_days'].value;
  const chapter09 = chapterMarkdown('09');
  const rows = { setter: rampGateRows(chapter09, 'setter'), closer: rampGateRows(chapter09, 'closer') };
  // In ramp: any track with a gate still to clear.
  const lines = reps.flatMap((rep) => (ramps.get(rep.id) ?? []).filter((ramp) => ramp.current !== null).map((ramp) => ({ rep, ramp })));
  // The deadline applies to the setter track: days since the rep started, against the days allowed to be fully ramped.
  const deadlineOf = (rep: (typeof reps)[number], track: string, cleared: readonly string[]) =>
    track === 'setter' ? deadlineStatus({ startedAt: rep.created_at, now, zone, deadlineDays, fullyRamped: cleared.includes('fully_ramped') }) : null;
  const overdue = lines.filter(({ rep, ramp }) => deadlineOf(rep, ramp.track, ramp.cleared.map((c) => c.gate))?.overdue).length;

  return (
    <>
      <PageHeader title="Ramp" description="Every rep with a gate still to clear, and the gate they are at. A gate is cleared when the manager marks it on the rep's page." />
      <TeamTabs current="ramp" />
      {lines.length === 0 ? (
        <EmptyState title="Nobody is in ramp">Every rep you manage has cleared every gate.</EmptyState>
      ) : (
        <Table head={['Rep', 'Track', 'Current gate', 'Figures, last completed week', 'What is missing', 'Cap', 'Started', 'Days since start']}>
          {lines.map(({ rep, ramp }) => {
            const result = ramp.results.find((r) => r.gate === ramp.current);
            const deadline = deadlineOf(rep, ramp.track, ramp.cleared.map((c) => c.gate));
            const active = ramp.current !== null && ramp.active.includes(ramp.current);
            const capped = ramp.current !== null && isCappedGate(ramp.track, ramp.current);
            return (
              <tr key={`${rep.id}-${ramp.track}`} data-rep-id={rep.id} data-track={ramp.track} data-gate={ramp.current ?? ''} data-overdue={deadline?.overdue ? 'yes' : 'no'}>
                <td><Link href={`/team/${rep.id}#ramp`}>{rep.name}</Link></td>
                <td>{ramp.track === 'setter' ? 'Setter' : 'Closer'}</td>
                <td><Md text={gateLabel(rows[ramp.track], ramp.track, ramp.current ?? '')} /></td>
                <td>{result ? <Badge tone={GATE_STATUS_TONES[result.status]}>{GATE_STATUS_LABELS[result.status]}</Badge> : null}</td>
                <td>{result?.missing.join(' ')}</td>
                <td data-cell="cap">
                  {result?.cap ?? ''}
                  {result?.cap ? <div className="muted">{!capped ? 'Held by the manager' : active ? (enforce ? 'Enforced' : 'Enforcement off') : 'Not enforced: no active ramp record'}</div> : null}
                </td>
                <td>{formatDate(rep.created_at, zone)}</td>
                <td data-cell="deadline">
                  {deadline ? (
                    <>
                      {deadline.days}
                      {deadline.deadline !== null ? ` of ${deadline.deadline}` : ''}
                      {deadline.overdue ? <div><Badge tone="bad">Past the deadline</Badge></div> : null}
                    </>
                  ) : (
                    <span className="muted">No deadline for this track</span>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      <p className={overdue > 0 ? 'notice notice-bad' : 'muted'} data-testid="ramp-deadline">
        {deadlineDays === null
          ? 'No deadline for being fully ramped is set (Company, Targets).'
          : `A setter is expected to be fully ramped within ${deadlineDays} days of starting. ${overdue === 0 ? 'Nobody is past it.' : `${overdue} ${overdue === 1 ? 'rep is' : 'reps are'} past it and not fully ramped.`}`}{' '}
        {deadlineIsSource ? <span className="source-figure">{"source team's figure"}</span> : null} Days are counted from the day the account was created.
      </p>
      <p className="notice notice-warn" data-testid="ramp-caps-note">
        {enforce
          ? 'A cap on connects, sets or self-set appointments is enforced for a rep who has an active ramp record at that gate: the setter queue and the attempt and booking forms stop when the day reaches it, unless the manager lifts it for the day. A rep with no ramp record is never capped. Start a ramp record on the rep\'s page.'
          : 'Cap enforcement is switched off (Company, Targets): the caps are shown, and nothing is blocked.'}{' '}
        The closer tiers are not enforced by the app: the manager holds those.
      </p>
      <ScriptPanel chapter="09" heading="Ramp gates" />
    </>
  );
}
