// The closer lead pool (playbook chapter 06, the daily outbound block: "leads who opted in and never
// booked"). A closer has no pool of their own, so "take next lead" on the closer list hands them the
// newest opted-in lead that nobody is working. Pure: the rule for one lead; closer-pool-data.ts runs
// the same rule in SQL.
import { parseBool } from './settings.ts';

/** Hours without setter activity before a closer may take a lead, when the setting is empty. The app's own default: the source gives no figure. */
export const CLOSER_POOL_IDLE_HOURS_APP_DEFAULT = 24;

export type CloserPoolSettings = { enabled: boolean; idleHours: number; idleIsAppDefault: boolean };

export function parseCloserPool(raw: Record<string, string | undefined>): CloserPoolSettings {
  const text = (raw.closer_pool_idle_hours ?? '').trim();
  const set = /^\d{1,4}$/.test(text) && Number(text) > 0 ? Number(text) : null;
  return { enabled: parseBool(raw.closer_pool_enabled, true), idleHours: set ?? CLOSER_POOL_IDLE_HOURS_APP_DEFAULT, idleIsAppDefault: set === null };
}

export type PoolLead = {
  id: number;
  opted_in_at: Date | string | null;
  closer_id: number | null;
  setter_id: number | null;
  status: string;
  do_not_contact: boolean;
  is_test: boolean;
  updated_at: Date | string;
  /** Appointments of any status, ever. */
  appointments: number;
  /** The latest contact attempt or message marked sent on the lead, or null. */
  last_activity_at: Date | string | null;
};

const time = (value: Date | string | null) => (value === null ? null : new Date(value).getTime());

/**
 * Is this lead in the closer pool? It opted in; it has no closer; it is still open (new or working)
 * and contactable; it is not a test; it never had an appointment; and no setter has worked it in
 * the last `idleHours`: no attempt or message logged, and, when it has a setter, no change to the
 * lead (being taken or assigned counts) in that time.
 */
export function inCloserPool(lead: PoolLead, now: Date, idleHours: number): boolean {
  if (lead.opted_in_at === null || lead.closer_id !== null) return false;
  if (lead.do_not_contact || lead.is_test) return false;
  if (lead.status !== 'new' && lead.status !== 'working') return false;
  if (lead.appointments > 0) return false;
  const cutoff = now.getTime() - idleHours * 3_600_000;
  const activity = time(lead.last_activity_at);
  if (activity !== null && activity >= cutoff) return false;
  if (lead.setter_id !== null && (time(lead.updated_at) as number) >= cutoff) return false;
  return true;
}

/** The lead "take next lead" gives a closer: the newest opt-in in the pool, or null when it is empty. */
export function nextFromPool<L extends PoolLead>(leads: readonly L[], now: Date, idleHours: number): L | null {
  const pool = leads.filter((lead) => inCloserPool(lead, now, idleHours));
  pool.sort((a, b) => (time(b.opted_in_at) as number) - (time(a.opted_in_at) as number) || b.id - a.id);
  return pool[0] ?? null;
}
