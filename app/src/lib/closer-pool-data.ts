// The closer lead pool in the database. Server-only. The condition is the same rule as
// inCloserPool() in closer-pool.ts, which is the tested statement of it.
import { query, queryOne } from './db.ts';

// $1 is the cut-off instant: now minus the idle hours. Alias `l` is the lead.
const IN_POOL = `
  l.opted_in_at is not null and l.closer_id is null
  and l.status in ('new', 'working') and not l.do_not_contact and not l.is_test
  and not exists (select 1 from appointments a where a.lead_id = l.id)
  and not exists (select 1 from contact_attempts c where c.lead_id = l.id and c.at >= $1)
  and not exists (select 1 from message_log m where m.lead_id = l.id and m.sent_at >= $1)
  and (l.setter_id is null or l.updated_at < $1)`;

const cutoff = (idleHours: number, now: Date) => new Date(now.getTime() - idleHours * 3_600_000);

/** How many leads a closer could take now. A count only: a closer never sees who is in the pool. */
export async function countCloserPool(idleHours: number, now: Date = new Date()): Promise<number> {
  const row = await queryOne<{ n: number }>(`select count(*)::int as n from leads l where ${IN_POOL}`, [cutoff(idleHours, now)]);
  return row?.n ?? 0;
}

/**
 * Make this closer the closer of the newest opt-in in the pool and return its id, or null when the
 * pool is empty. Safe when two closers press at once: each locks a different lead.
 */
export async function takeFromCloserPool(closerId: number, idleHours: number, now: Date = new Date()): Promise<number | null> {
  const row = await queryOne<{ id: number }>(
    `update leads set closer_id = $2, updated_at = now()
      where id = (
        select l.id from leads l
         where ${IN_POOL}
         order by l.opted_in_at desc, l.id desc
         limit 1
         for update skip locked)
        and closer_id is null
      returning id`,
    [cutoff(idleHours, now), closerId],
  );
  return row?.id ?? null;
}
