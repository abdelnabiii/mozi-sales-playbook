import Link from 'next/link';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { query } from '@/lib/db';
import { isExec } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { listReps, reviewQueue, scopeIds } from '@/lib/team-data';
import { formatDate } from '@/lib/time';

export const metadata = { title: 'Call review' };

export default async function ReviewsPage() {
  const user = await requireRole('manager', 'exec');
  const [zone, reps] = await Promise.all([getTimezone(), listReps(user)]);
  const [queue, past] = await Promise.all([
    reviewQueue(scopeIds(user, reps)),
    query<{ id: number; rep_id: number; rep_name: string; reviewer_name: string | null; weakest_stage: string | null; behaviour: string | null; created_at: Date }>(
      `select s.id, s.rep_id, r.name as rep_name, v.name as reviewer_name, s.weakest_stage, s.behaviour, s.created_at
         from scorecards s join users r on r.id = s.rep_id left join users v on v.id = s.reviewer_id
        where $1::boolean or r.manager_id = $2
        order by s.created_at desc limit 100`,
      [isExec(user), user.id],
    ),
  ]);

  return (
    <>
      <PageHeader title="Call review" description="Calls waiting for review come from the hardest-call links in end-of-day reports and from appointments with a recording link." />
      <TeamTabs current="reviews" />
      <h2 className="section-title">
        Waiting for review <span className="count" data-testid="waiting-count">{queue.length}</span>
      </h2>
      {queue.length === 0 ? (
        <EmptyState title="No calls are waiting" />
      ) : (
        <Table head={['Day', 'Rep', 'From', 'Recording', '']}>
          {queue.map((item, i) => {
            const href = item.kind === 'appointment' ? `/team/reviews/new?appointment=${item.appointment_id}` : `/team/reviews/new?${new URLSearchParams({ url: item.url, rep: String(item.rep_id) })}`;
            return (
              <tr key={i} data-queue-kind={item.kind} data-rep-id={item.rep_id}>
                <td>{formatDate(`${item.day}T12:00:00Z`, 'UTC')}</td>
                <td><Link href={`/team/${item.rep_id}`}>{item.rep_name}</Link></td>
                <td>{item.kind === 'appointment' ? `Call with ${item.lead_name}` : 'Hardest call of the day (end-of-day report)'}</td>
                <td><a href={item.url} rel="noreferrer noopener" target="_blank">Open recording</a></td>
                <td className="cell-actions"><Link href={href} className="button button-secondary button-small">Review</Link></td>
              </tr>
            );
          })}
        </Table>
      )}

      <h2 className="section-title">Past scorecards</h2>
      {past.rows.length === 0 ? (
        <EmptyState title="No scorecards yet" />
      ) : (
        <Table head={['Date', 'Rep', 'Weakest stage', 'One behaviour to change', 'Reviewer', '']}>
          {past.rows.map((row) => (
            <tr key={row.id} data-scorecard-id={row.id}>
              <td>{formatDate(row.created_at, zone)}</td>
              <td><Link href={`/team/${row.rep_id}`}>{row.rep_name}</Link></td>
              <td>{row.weakest_stage}</td>
              <td>{row.behaviour}</td>
              <td>{row.reviewer_name}</td>
              <td className="cell-actions"><Link href={`/team/reviews/${row.id}`}>Open</Link></td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
