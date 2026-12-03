import { AutoRefresh } from '@/components/AutoRefresh';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import type { LeaderboardRow } from '@/lib/leaderboard';
import { leaderboard } from '@/lib/leaderboard';
import { periodRange } from '@/lib/periods';
import { isRep } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { formatTime } from '@/lib/time';

export const metadata = { title: 'Leaderboard' };
// Read on every load, so a sale shows as soon as it is tagged.
export const dynamic = 'force-dynamic';

type Row = LeaderboardRow;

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
  const [closerRows, setterRows] = await Promise.all([leaderboard('closer', week, month), leaderboard('setter', week, month)]);

  return (
    <>
      <PageHeader
        title="Leaderboard"
        description={`Closes by closer, and sets that closed by setter. Counted from the sales records at ${formatTime(now, zone)} (${zone}). Test leads are left out.`}
        actions={isRep(user) ? <LinkButton href={`/team/${user.id}`}>My results</LinkButton> : null}
      />
      <AutoRefresh seconds={60} />
      <Board title="Closers: closes" unit="closes" rows={closerRows} me={user.id} />
      <Board title="Setters: sets that closed" unit="sets-closed" rows={setterRows} me={user.id} />
    </>
  );
}
