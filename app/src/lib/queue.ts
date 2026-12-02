// The setter's queue for today (playbook chapter 03, contact cadence). Pure.
import type { CadenceAttempt, CadenceLead, CadenceStatus } from './cadence.ts';
import { cadenceStatus } from './cadence.ts';
import type { Cadence } from './settings.ts';

export type QueueAttempt = CadenceAttempt & { outcome: string };

export type QueueInput<L extends CadenceLead> = {
  lead: L;
  attempts: readonly QueueAttempt[];
  sentKeys: readonly string[];
};

export type QueueEntry<L extends CadenceLead> = {
  lead: L;
  cadence: CadenceStatus;
  /** The most recent attempt on any channel, or null. */
  lastAttempt: QueueAttempt | null;
  /** No attempt of any kind yet: a new opt-in, to be called first. */
  untouched: boolean;
};

/**
 * Sort leads into what is due now and what is overdue.
 *
 * Due now: leads never contacted first (speed to lead), then by cadence day
 * (earliest first), then the oldest opt-in first. Overdue: oldest first.
 * Leads that are opted out, marked do not contact, or no longer with a setter
 * (set, won, lost and so on) appear in neither list; nor do leads with nothing
 * due today and nothing missed, or whose cadence is finished.
 */
export function buildSetterQueue<L extends CadenceLead>(
  items: readonly QueueInput<L>[],
  cadence: Cadence,
  zone: string,
  now: Date,
): { due: QueueEntry<L>[]; overdue: QueueEntry<L>[] } {
  const due: QueueEntry<L>[] = [];
  const overdue: QueueEntry<L>[] = [];
  for (const item of items) {
    const status = cadenceStatus({ lead: item.lead, attempts: item.attempts, sentKeys: item.sentKeys, cadence, zone, now });
    if (!status.active) continue;
    let lastAttempt: QueueAttempt | null = null;
    for (const attempt of item.attempts) {
      if (!lastAttempt || new Date(attempt.at).getTime() > new Date(lastAttempt.at).getTime()) lastAttempt = attempt;
    }
    const entry = { lead: item.lead, cadence: status, lastAttempt, untouched: item.attempts.length === 0 };
    if (status.dueNow) due.push(entry);
    else if (status.overdue) overdue.push(entry);
  }
  const started = (entry: QueueEntry<L>) => entry.cadence.startedAt.getTime();
  due.sort(
    (a, b) =>
      Number(b.untouched) - Number(a.untouched) ||
      a.cadence.day - b.cadence.day ||
      started(a) - started(b),
  );
  overdue.sort((a, b) => started(a) - started(b));
  return { due, overdue };
}
