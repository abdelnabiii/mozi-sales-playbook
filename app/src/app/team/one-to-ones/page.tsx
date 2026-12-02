import Link from 'next/link';
import { Badge } from '@/components/Badge';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import type { MetricKey } from '@/lib/funnel';
import { METRICS } from '@/lib/funnel';
import { isExec, isLeader } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { listReps } from '@/lib/team-data';
import { dayKey, formatDate } from '@/lib/time';
import { CreateOneToOneForm } from '../TeamForms';

export const metadata = { title: 'One-to-ones' };

type Row = {
  id: number; rep_id: number; rep_name: string; manager_name: string | null; meeting_date: string; status: string;
  focus_metric: string | null; focus_behaviour: string | null; rep_prepared_at: Date | null;
};

export default async function OneToOnesPage() {
  const user = await requireUser();
  const leader = isLeader(user);
  const zone = await getTimezone();
  const today = dayKey(new Date(), zone);
  // A rep sees their own records; a manager their reps'; top management everyone's.
  const [{ rows }, reps] = await Promise.all([
    query<Row>(
      `select o.id, o.rep_id, r.name as rep_name, m.name as manager_name, o.meeting_date::text as meeting_date, o.status,
              o.focus_metric, o.focus_behaviour, o.rep_prepared_at
         from one_to_ones o join users r on r.id = o.rep_id left join users m on m.id = o.manager_id
        where o.rep_id = $1 or $2::boolean or ($3::boolean and r.manager_id = $1)
        order by lower(r.name), o.meeting_date desc, o.id desc
        limit 300`,
      [user.id, isExec(user), leader],
    ),
    leader ? listReps(user) : Promise.resolve([]),
  ]);
  const upcoming = rows.filter((row) => row.status === 'scheduled').sort((a, b) => a.meeting_date.localeCompare(b.meeting_date));
  const past = rows.filter((row) => row.status !== 'scheduled');

  const table = (list: Row[]) => (
    <Table head={['Rep', 'Date', 'Rep preparation', 'One metric', 'One behaviour', '']}>
      {list.map((row) => (
        <tr key={row.id} data-one-to-one={row.id} data-rep-id={row.rep_id}>
          <td>{leader ? <Link href={`/team/${row.rep_id}`}>{row.rep_name}</Link> : row.rep_name}</td>
          <td>{formatDate(`${row.meeting_date}T12:00:00Z`, 'UTC')}</td>
          <td>{row.rep_prepared_at ? <Badge tone="good">Done</Badge> : <Badge tone="warn">Not done</Badge>}</td>
          <td>{row.focus_metric && row.focus_metric in METRICS ? METRICS[row.focus_metric as MetricKey].label : ''}</td>
          <td>{row.focus_behaviour}</td>
          <td className="cell-actions"><Link href={`/team/one-to-ones/${row.id}`}>Open</Link></td>
        </tr>
      ))}
    </Table>
  );

  return (
    <>
      <PageHeader title="One-to-ones" description={leader ? 'One metric and one behaviour for each rep, each week.' : 'Your own one-to-ones. Fill in your preparation before the meeting.'} />
      {leader ? <TeamTabs current="one-to-ones" /> : null}
      <div className="split">
        <div className="split-main">
          {leader ? (
            <section aria-labelledby="new-title">
              <h2 id="new-title" className="section-title">New one-to-one</h2>
              <CreateOneToOneForm reps={reps.map((rep) => ({ id: rep.id, name: rep.name }))} today={today} />
            </section>
          ) : null}
          <h2 className="section-title">Upcoming</h2>
          {upcoming.length === 0 ? <EmptyState title="None scheduled" /> : table(upcoming)}
          <h2 className="section-title">Past</h2>
          {past.length === 0 ? <EmptyState title="None completed yet" /> : table(past)}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="10" heading="Preparation rules" enforceChapterAccess={false} open />
          <ScriptPanel chapter="10" heading="The weekly one-to-one" />
        </aside>
      </div>
    </>
  );
}
