// The leaderboard counts. Server-only. Counts only: sale amounts and pay are never selected here,
// so they cannot reach a rep's screen. Sales to a test lead are left out.
import { query } from './db.ts';
import type { Range } from './periods.ts';
import { notTestLead } from './test-leads.ts';

export type LeaderboardRow = { id: number; name: string; week: number; month: number };

/** Closes by closer, or sets that closed by setter, for the week and the month given. Every active person with the role is listed. */
export async function leaderboard(kind: 'closer' | 'setter', week: Range, month: Range): Promise<LeaderboardRow[]> {
  const column = kind === 'closer' ? 's.closer_id' : 's.setter_id';
  const extra = kind === 'closer' ? '' : 'and not s.self_generated';
  // The week can start in the month before, so the join reads from whichever starts first.
  const from = new Date(Math.min(week.start.getTime(), month.start.getTime()));
  const to = new Date(Math.max(week.end.getTime(), month.end.getTime()));
  const { rows } = await query<LeaderboardRow>(
    `select u.id, u.name,
            count(s.id) filter (where s.closed_at >= $2 and s.closed_at < $3)::int as week,
            count(s.id) filter (where s.closed_at >= $4 and s.closed_at < $5)::int as month
       from users u
       left join sales s on ${column} = u.id and s.closed_at >= $6 and s.closed_at < $7 ${extra} and ${notTestLead('s')}
      where u.active and u.roles && array[$1]::text[]
      group by u.id, u.name
      order by month desc, week desc, lower(u.name)`,
    [kind, week.start, week.end, month.start, month.end, from, to],
  );
  return rows;
}

/** A person's lifetime sales for the ladder page: as the setter of the appointment, and as the closer. */
export async function lifetimeSales(userId: number): Promise<{ as_setter: number; as_closer: number }> {
  const { rows } = await query<{ as_setter: number; as_closer: number }>(
    `select (select count(*)::int from sales s where s.setter_id = $1 and ${notTestLead('s')}) as as_setter,
            (select count(*)::int from sales s where s.closer_id = $1 and ${notTestLead('s')}) as as_closer`,
    [userId],
  );
  return rows[0] ?? { as_setter: 0, as_closer: 0 };
}
