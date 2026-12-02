import Link from 'next/link';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { query } from '@/lib/db';
import { isExec, isLeader } from '@/lib/roles';
import { formatDate } from '@/lib/time';
import type { CoachingPlan } from './CoachingFields';
import { OUTCOME_LABELS, PLAN_SELECT } from './data';

export const metadata = { title: 'Coaching plans' };

export default async function CoachingPage() {
  // Everyone signed in may open this page; what it lists depends on who they are.
  const user = await requireRole('setter', 'closer', 'manager', 'exec');
  const leader = isLeader(user);
  // A manager sees plans for the people they manage; top management sees all; a rep sees only their own.
  const { rows } = await query<CoachingPlan>(
    `${PLAN_SELECT} where ${leader ? '($1::boolean or r.manager_id = $2)' : 'p.rep_id = $2 and not $1::boolean'} order by p.start_date desc, p.id desc limit 200`,
    [leader && isExec(user), user.id],
  );
  const day = (key: string) => formatDate(`${key}T12:00:00Z`, 'UTC');

  return (
    <>
      <PageHeader
        title="Coaching plans"
        description={leader ? 'Two-week coaching plans for the people you manage: one behaviour, clear targets, two check-ins and an outcome.' : 'Your own two-week coaching plans.'}
        actions={leader ? <LinkButton href="/team/coaching/new" variant="primary">New coaching plan</LinkButton> : undefined}
      />
      {leader ? <TeamTabs current="coaching" /> : null}
      {rows.length === 0 ? (
        <EmptyState title="No coaching plans">{leader ? 'A plan starts when a rep is a week behind their gate or targets. Open one from the rep’s page or with the button above.' : 'You have no coaching plan.'}</EmptyState>
      ) : (
        <Table head={['Rep', 'Dates', 'The one behaviour', 'Manager', 'Outcome', '']}>
          {rows.map((plan) => (
            <tr key={plan.id} data-plan-id={plan.id}>
              <td>{leader ? <Link href={`/team/${plan.rep_id}`}>{plan.rep_name}</Link> : plan.rep_name}</td>
              <td>{day(plan.start_date)} to {day(plan.end_date)}</td>
              <td>{plan.behaviour}</td>
              <td>{plan.manager_name}</td>
              <td>{plan.outcome ? <Badge tone={plan.outcome === 'met' ? 'good' : plan.outcome === 'extended' ? 'warn' : 'bad'}>{OUTCOME_LABELS[plan.outcome]}</Badge> : <Badge tone="accent">Running</Badge>}</td>
              <td className="cell-actions"><Link href={`/team/coaching/${plan.id}`}>Open</Link></td>
            </tr>
          ))}
        </Table>
      )}
      <ScriptPanel chapter="09" heading="When to let someone go" />
    </>
  );
}
