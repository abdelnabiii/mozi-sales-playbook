import Link from 'next/link';
import { Badge } from '@/components/Badge';
import { EmptyState } from '@/components/EmptyState';
import { GATE_STATUS_LABELS, GATE_STATUS_TONES, gateLabel } from '@/components/GateList';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { rampGateRows } from '@/lib/content-tables';
import { getTimezone } from '@/lib/settings';
import { chapterMarkdown, listReps, loadRamp } from '@/lib/team-data';
import { formatDate } from '@/lib/time';

export const metadata = { title: 'Ramp' };

export default async function RampPage() {
  const user = await requireRole('manager', 'exec');
  const now = new Date();
  const [zone, reps] = await Promise.all([getTimezone(), listReps(user)]);
  const ramps = await loadRamp(reps, zone, now);
  const chapter09 = chapterMarkdown('09');
  const rows = { setter: rampGateRows(chapter09, 'setter'), closer: rampGateRows(chapter09, 'closer') };
  // In ramp: any track with a gate still to clear.
  const lines = reps.flatMap((rep) => (ramps.get(rep.id) ?? []).filter((ramp) => ramp.current !== null).map((ramp) => ({ rep, ramp })));

  return (
    <>
      <PageHeader title="Ramp" description="Every rep with a gate still to clear, and the gate they are at. A gate is cleared when the manager marks it on the rep's page." />
      <TeamTabs current="ramp" />
      {lines.length === 0 ? (
        <EmptyState title="Nobody is in ramp">Every rep you manage has cleared every gate.</EmptyState>
      ) : (
        <Table head={['Rep', 'Track', 'Current gate', 'Figures, last completed week', 'What is missing', 'Cap (guidance only)', 'Started']}>
          {lines.map(({ rep, ramp }) => {
            const result = ramp.results.find((r) => r.gate === ramp.current);
            return (
              <tr key={`${rep.id}-${ramp.track}`} data-rep-id={rep.id} data-track={ramp.track} data-gate={ramp.current ?? ''}>
                <td><Link href={`/team/${rep.id}#ramp`}>{rep.name}</Link></td>
                <td>{ramp.track === 'setter' ? 'Setter' : 'Closer'}</td>
                <td><Md text={gateLabel(rows[ramp.track], ramp.track, ramp.current ?? '')} /></td>
                <td>{result ? <Badge tone={GATE_STATUS_TONES[result.status]}>{GATE_STATUS_LABELS[result.status]}</Badge> : null}</td>
                <td>{result?.missing.join(' ')}</td>
                <td>{result?.cap ?? ''}</td>
                <td>{formatDate(rep.created_at, zone)}</td>
              </tr>
            );
          })}
        </Table>
      )}
      <p className="notice notice-warn">
        The caps are shown as guidance. The setter queue and the closer list do not limit leads by gate: the manager holds the cap.
      </p>
      <ScriptPanel chapter="09" heading="Ramp gates" />
    </>
  );
}
