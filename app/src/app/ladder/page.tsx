import { Badge } from '@/components/Badge';
import { EmptyState } from '@/components/EmptyState';
import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import type { PublicLadderStep } from '@/lib/ladder';
import { LADDER_PUBLIC_COLUMNS, standingAgainst } from '@/lib/ladder';
import { hasRole, isExec } from '@/lib/roles';

export const metadata = { title: 'Ladder' };

export default async function LadderPage() {
  const user = await requireUser();
  const setter = hasRole(user, 'setter');
  const closer = hasRole(user, 'closer');
  const [steps, own] = await Promise.all([
    // The pay change note is not selected here: it is top management's alone.
    query<PublicLadderStep>(`select ${LADDER_PUBLIC_COLUMNS} from ladder_steps order by position`),
    setter || closer
      ? queryOne<{ as_setter: number; as_closer: number }>(
          `select (select count(*)::int from sales where setter_id = $1) as as_setter, (select count(*)::int from sales where closer_id = $1) as as_closer`,
          [user.id],
        )
      : null,
  ]);
  const lifetime = { setter: own?.as_setter ?? 0, closer: own?.as_closer ?? 0 };
  const mine = (track: 'setter' | 'closer') => (track === 'setter' ? setter : closer);

  return (
    <>
      <PageHeader
        title="Career ladder"
        description="Each step, what reaches it and the perk it carries. Steps are tied to lifetime sales, not to time served. Reaching a threshold makes you eligible for the next opening; it does not create the opening."
        actions={isExec(user) ? <LinkButton href="/company/ladder">Edit the ladder</LinkButton> : undefined}
      />
      {own ? (
        <dl className="tiles" aria-label="Your lifetime sales">
          {setter ? <div className="tile" data-lifetime="setter"><dt>Lifetime closed sales from your appointments</dt><dd className="tile-value">{lifetime.setter}</dd></div> : null}
          {closer ? <div className="tile" data-lifetime="closer"><dt>Your lifetime closed sales</dt><dd className="tile-value">{lifetime.closer}</dd></div> : null}
        </dl>
      ) : null}
      {steps.rows.length === 0 ? (
        <EmptyState title="The ladder has not been set yet">Top management sets the steps and their thresholds.</EmptyState>
      ) : (
        <Table head={['Step', 'Title', 'How reached', 'Lifetime-volume threshold', 'Perk', ...(own ? ['Where you stand'] : [])]}>
          {steps.rows.map((step) => {
            const standing = own && mine(step.track) ? standingAgainst(step.threshold, lifetime[step.track]) : null;
            return (
              <tr key={step.id} data-ladder-step={step.position}>
                <td>{step.position}</td>
                <td><strong>{step.title}</strong></td>
                <td>{step.how_reached}</td>
                <td className="num">{step.threshold === null ? <span className="muted">Not set</span> : `${step.threshold.toLocaleString('en-GB')} ${step.track === 'setter' ? 'closed sales from own appointments' : 'closed sales'}`}</td>
                <td>{step.perk}</td>
                {own ? (
                  <td data-standing>
                    {standing === null ? <span className="muted">Not your track</span> : standing.reached === null ? <span className="muted">No threshold set</span> : standing.reached ? <Badge tone="good">Threshold reached</Badge> : `${lifetime[step.track]} of ${step.threshold}: ${standing.remaining} to go`}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}
