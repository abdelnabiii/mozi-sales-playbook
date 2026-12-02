import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/Badge';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireUser } from '@/lib/auth';
import { scorecardCriteria } from '@/lib/content-tables';
import { queryOne } from '@/lib/db';
import { isLeader } from '@/lib/roles';
import type { Score } from '@/lib/scorecard';
import { isScore, SCORE_LABELS, stageScores } from '@/lib/scorecard';
import { getTimezone, placeholders } from '@/lib/settings';
import { chapterMarkdown, requireRep } from '@/lib/team-data';
import { formatDateTime } from '@/lib/time';

export const metadata = { title: 'Scorecard' };

const TONES: Record<Score, 'good' | 'warn' | 'bad'> = { met: 'good', partly: 'warn', not_met: 'bad' };

type Row = {
  id: number; rep_id: number; appointment_id: number | null; recording_url: string | null; scores: Record<string, unknown>;
  weakest_stage: string | null; behaviour: string | null; notes: string | null; created_at: Date; reviewer_name: string | null;
};

export default async function ScorecardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  const card = await queryOne<Row>(
    `select s.id, s.rep_id, s.appointment_id, s.recording_url, s.scores, s.weakest_stage, s.behaviour, s.notes, s.created_at, u.name as reviewer_name
       from scorecards s left join users u on u.id = s.reviewer_id where s.id = $1`,
    [Number(id)],
  );
  if (!card) {
    // A rep learns nothing about which ids exist.
    if (!isLeader(user)) await requireRep(user, '0');
    notFound();
  }
  // The rep reads their own scorecards; their manager and top management read them too.
  const { rep } = await requireRep(user, String(card.rep_id));
  const [zone, team] = await Promise.all([getTimezone(), placeholders()]);
  const criteria = scorecardCriteria(chapterMarkdown('10'));
  const stages = stageScores(criteria, card.scores);

  return (
    <>
      <PageHeader
        title="Scorecard"
        description={
          <>
            <Link href={`/team/${rep.id}`}>{rep.name}</Link>, reviewed {formatDateTime(card.created_at, zone)}
            {card.reviewer_name ? ` by ${card.reviewer_name}` : ''}.{' '}
            {card.recording_url ? <a href={card.recording_url} rel="noreferrer noopener" target="_blank">Open the recording</a> : null}
          </>
        }
      />
      {isLeader(user) ? <TeamTabs current="reviews" /> : null}
      <dl className="facts">
        <div>
          <dt>Weakest stage</dt>
          <dd data-testid="weakest-stage">{card.weakest_stage ?? 'Not scored'}</dd>
        </div>
        <div>
          <dt>One behaviour to change</dt>
          <dd data-testid="behaviour">{card.behaviour}</dd>
        </div>
        {stages.map((stage) => (
          <div key={stage.stage}>
            <dt>{stage.stage}</dt>
            <dd>{stage.average === null ? 'Not scored' : `${Math.round((stage.average / 2) * 100)}% of ${stage.scored} scored`}</dd>
          </div>
        ))}
      </dl>
      <Table head={['Stage', 'Criteria', 'Score']}>
        {criteria.map((criterion) => {
          const score = card.scores[criterion.key];
          return (
            <tr key={criterion.key}>
              <td>{criterion.stage}</td>
              <td><Md text={criterion.criterion} values={team} /></td>
              <td>{isScore(score) ? <Badge tone={TONES[score]}>{SCORE_LABELS[score]}</Badge> : <span className="muted">Not scored</span>}</td>
            </tr>
          );
        })}
      </Table>
      {card.notes ? (
        <>
          <h2 className="section-title">Notes</h2>
          <p className="lead-notes">{card.notes}</p>
        </>
      ) : null}
    </>
  );
}
