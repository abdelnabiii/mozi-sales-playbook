import { AutoRefresh } from '@/components/AutoRefresh';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import type { Range } from '@/lib/periods';
import { periodRange } from '@/lib/periods';
import { isRep } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { formatTime } from '@/lib/time';

export const metadata = { title: 'Leaderboard' };
// Read on every load, so a sale shows as soon as it is tagged.
export const dynamic = 'force-dynamic';

type Row = { id: number; name: string; week: number; month: number };

/** Counts only. Sale amounts and pay are never selected here, so they cannot reach a rep's screen. */
async function board(kind: 'closer' | 'setter', week: Range, month: Range): Promise<Row[]> {
  const column = kind === 'closer' ? 's.closer_id' : 's.setter_id';
  const extra = kind === 'closer' ? '' : 'and not s.self_generated';
  // The week can start in the month before, so the join reads from whichever starts first.
  const from = new Date(Math.min(week.start.getTime(), month.start.getTime()));
  const to = new Date(Math.max(week.end.getTime(), month.end.getTime()));
  const { rows } = await query<Row>(
    `select u.id, u.name,
            count(s.id) filter (where s.closed_at >= $2 and s.closed_at < $3)::int as week,
            count(s.id) filter (where s.closed_at >= $4 and s.closed_at < $5)::int as month
       from users u
       left join sales s on ${column} = u.id and s.closed_at >= $6 and s.closed_at < $7 ${extra}
      where u.active and u.roles && array[$1]::text[]
      group by u.id, u.name
      order by month desc, week desc, lower(u.name)`,
    [kind, week.start, week.end, month.start, month.end, from, to],
  );
  return rows;
}

function Board({ title, unit, rows, me }: { title: string; unit: string; rows: Row[]; me: number }) {
  return (
    <section data-board={unit}>
      <h2 className="section-title">{title}</h2>
      {rows.length === 0 ? (
        <EmptyState title="Nobody to rank yet" />
      ) : (
        <Table head={['', 'Name', 'This month', 'This week']}>
          {rows.map((row, i) => (
            <tr key={row.id} data-user-id={row.id} aria-current={row.id === me ? 'true' : undefined}>
              <td className="leaderboard-rank">{i + 1}</td>
              <td>{row.id === me ? <strong>{row.name} (you)</strong> : row.name}</td>
              <td className="num" data-month>{row.month}</td>
              <td className="num" data-week>{row.week}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

export default async function LeaderboardPage() {
  const user = await requireUser();
  const now = new Date();
  const zone = await getTimezone();
  const week = periodRange('this_week', now, zone);
  const month = periodRange('this_month', now, zone);
  const [closerRows, setterRows] = await Promise.all([board('closer', week, month), board('setter', week, month)]);

  return (
    <>
      <PageHeader
        title="Leaderboard"
        description={`Closes by closer, and sets that closed by setter. Counted from the sales records at ${formatTime(now, zone)} (${zone}).`}
        actions={isRep(user) ? <LinkButton href={`/team/${user.id}`}>My results</LinkButton> : null}
      />
      <AutoRefresh seconds={60} />
      <Board title="Closers: closes" unit="closes" rows={closerRows} me={user.id} />
      <Board title="Setters: sets that closed" unit="sets-closed" rows={setterRows} me={user.id} />
    </>
  );
}
