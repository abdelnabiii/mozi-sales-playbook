import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { renderMarkdown } from '@/lib/content';
import { scorecardCriteria } from '@/lib/content-tables';
import { queryOne } from '@/lib/db';
import { placeholders } from '@/lib/settings';
import { chapterMarkdown, requireRep } from '@/lib/team-data';
import { ScorecardForm } from './ScorecardForm';

export const metadata = { title: 'New scorecard' };

export default async function NewScorecardPage({ searchParams }: { searchParams: Promise<{ appointment?: string; url?: string; rep?: string }> }) {
  const user = await requireRole('manager', 'exec');
  const params = await searchParams;
  let repId = params.rep ?? '';
  let appointmentId: number | null = null;
  let url = params.url ?? '';
  let subject = 'Recording';
  if (params.appointment !== undefined) {
    if (!/^\d{1,15}$/.test(params.appointment)) notFound();
    const appointment = await queryOne<{ id: number; closer_id: number | null; recording_url: string | null; lead_id: number; lead_name: string }>(
      `select a.id, a.closer_id, a.recording_url, a.lead_id, l.name as lead_name from appointments a join leads l on l.id = a.lead_id where a.id = $1`,
      [Number(params.appointment)],
    );
    if (!appointment || appointment.closer_id === null) notFound();
    appointmentId = appointment.id;
    repId = String(appointment.closer_id);
    url = appointment.recording_url ?? '';
    subject = `Call with ${appointment.lead_name}`;
  } else if (!/^https?:\/\/\S+$/i.test(url)) {
    notFound();
  }
  // 404 or 403 unless this person manages the rep.
  const { rep, canManage } = await requireRep(user, repId);
  if (!canManage) notFound();
  const team = await placeholders();
  const criteria = scorecardCriteria(chapterMarkdown('10')).map((c) => ({
    key: c.key,
    stage: c.stage,
    html: renderMarkdown(c.criterion, team).trim().replace(/^<p>/, '').replace(/<\/p>$/, ''),
  }));

  return (
    <>
      <PageHeader
        title="New scorecard"
        description={
          <>
            {subject}, taken by <Link href={`/team/${rep.id}`}>{rep.name}</Link>.{' '}
            {url ? (
              <a href={url} rel="noreferrer noopener" target="_blank">Open the recording</a>
            ) : (
              'No recording link is saved for this appointment.'
            )}
          </>
        }
      />
      <TeamTabs current="reviews" />
      <div className="split">
        <div className="split-main">
          <ScorecardForm criteria={criteria} appointmentId={appointmentId} url={appointmentId === null ? url : ''} repId={rep.id} />
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="10" heading="Call review scorecard by script stage" open />
          <ScriptPanel chapter="11" heading="Diagnosis by script stage" />
          <ScriptPanel chapter="09" heading="Call review procedure" />
        </aside>
      </div>
    </>
  );
}
