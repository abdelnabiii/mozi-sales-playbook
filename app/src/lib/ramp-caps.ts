// The ramp caps for one person today, from the database. Server-only. The rule is capLines() in
// ramp.ts; this module only gathers what it needs: the person's ramp records, the thresholds, the
// day's counts and whether a manager has lifted the cap for the day.
import { query, queryOne } from './db.ts';
import type { CapKind, CapLine, RampRecord } from './ramp.ts';
import { capLines, parseRampThresholds, rampCapsEnforced } from './ramp.ts';
import { getAllSettings } from './settings.ts';
import { notTestLead } from './test-leads.ts';
import { dayBounds, dayKey } from './time.ts';

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> }; // eslint-disable-line @typescript-eslint/no-explicit-any
const pool: Db = { query: (text, params) => query(text, params) };

/** Today's counts against the three caps: calls answered, first appointments set as setter, and first appointments self-set as closer. Test leads are left out. */
export async function capCountsToday(userId: number, zone: string, now: Date = new Date(), db: Db = pool): Promise<Record<CapKind, number>> {
  const { start, end } = dayBounds(now, zone);
  const { rows } = await db.query(
    `select
       (select count(*)::int from contact_attempts c
         where ${notTestLead('c')} and c.user_id = $1 and c.channel = 'call' and c.outcome in ('connected', 'conversation') and c.at >= $2 and c.at < $3) as connects,
       (select count(*)::int from appointments a
         where ${notTestLead('a')} and a.setter_id = $1 and a.kind = 'first' and a.booked_by = 'setter' and a.booked_at >= $2 and a.booked_at < $3) as sets,
       (select count(*)::int from appointments a
         where ${notTestLead('a')} and a.closer_id = $1 and a.kind = 'first' and a.booked_by = 'closer' and a.booked_at >= $2 and a.booked_at < $3) as self_sets`,
    [userId, start, end],
  );
  return { connects: rows[0]?.connects ?? 0, sets: rows[0]?.sets ?? 0, self_sets: rows[0]?.self_sets ?? 0 };
}

export type CapState = { lines: CapLine[]; enforce: boolean; overridden: boolean; day: string };

/** The caps that apply to this person today. Empty for anyone with no active ramp record: they are never capped. */
export async function loadCapState(userId: number, zone: string, now: Date = new Date(), db: Db = pool): Promise<CapState> {
  const day = dayKey(now, zone);
  const [records, settings] = await Promise.all([
    db.query(`select track, gate, status from ramp_status where user_id = $1`, [userId]),
    getAllSettings(),
  ]);
  const enforce = rampCapsEnforced(settings);
  const active = (records.rows as RampRecord[]).filter((record) => record.status === 'in_progress');
  if (active.length === 0) return { lines: [], enforce, overridden: false, day };
  const [counts, override] = await Promise.all([
    capCountsToday(userId, zone, now, db),
    db.query(`select 1 from ramp_cap_overrides where user_id = $1 and day = $2`, [userId, day]),
  ]);
  const overridden = override.rows.length > 0;
  return { lines: capLines({ records: active, thresholds: parseRampThresholds(settings), counts, enforce, overridden }), enforce, overridden, day };
}

/** Today's override for a person, with who gave it, or null. */
export async function getCapOverride(userId: number, day: string): Promise<{ granted_by_name: string | null; reason: string | null; created_at: Date } | null> {
  return queryOne(
    `select u.name as granted_by_name, o.reason, o.created_at from ramp_cap_overrides o left join users u on u.id = o.granted_by where o.user_id = $1 and o.day = $2`,
    [userId, day],
  );
}
