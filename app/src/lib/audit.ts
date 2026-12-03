// The audit log (migration 007): every correction of a recorded fact, with who made it, when,
// what the record was before and after, and the reason given. Server-only.
import { query } from './db.ts';

type Client = { query: (text: string, params?: unknown[]) => Promise<unknown> };
const pool: Client = { query: (text, params) => query(text, params) };

export type AuditEntity = 'appointment' | 'lead' | 'user';
export type AuditEntry = {
  actorId: number | null;
  entity: AuditEntity;
  entityId: number;
  /** A short fixed word for what was done, for example 'correct_outcome'. */
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
};

/** Write one entry. Pass the transaction client so the entry is saved with the change it records, or not at all. */
export async function writeAudit(entry: AuditEntry, client: Client = pool): Promise<void> {
  await client.query(
    `insert into audit_log (actor_id, entity, entity_id, action, before, after, reason) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
    [entry.actorId, entry.entity, entry.entityId, entry.action, entry.before === null ? null : JSON.stringify(entry.before), entry.after === null ? null : JSON.stringify(entry.after), entry.reason],
  );
}

export type AuditRow = {
  id: number;
  at: Date;
  actor_name: string | null;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
};

/** The history of one record, newest first. */
export async function listAudit(entity: AuditEntity, entityId: number, limit = 50): Promise<AuditRow[]> {
  const { rows } = await query<AuditRow>(
    `select a.id, a.at, u.name as actor_name, a.action, a.before, a.after, a.reason
       from audit_log a left join users u on u.id = a.actor_id
      where a.entity = $1 and a.entity_id = $2
      order by a.at desc, a.id desc limit $3`,
    [entity, entityId, limit],
  );
  return rows;
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  correct_outcome: 'Call corrected',
  reverse_opt_out: 'Opt-out reversed',
  mark_test: 'Marked as a test lead',
  unmark_test: 'Test mark removed',
  ramp_cap_override: 'Ramp cap lifted for the day',
};
