// The closer's priority list (playbook chapter 06, "The priority list"). Pure:
// given one closer's leads, their appointments and referral asks, return the
// groups in working order. Opted-out leads appear nowhere.
import { dayDiff } from './time.ts';

export const PRIORITY_GROUPS = ['p1_buyer', 'p1_setter', 'p2', 'p3', 'block_referrals', 'block_unbooked'] as const;
export type PriorityGroup = (typeof PRIORITY_GROUPS)[number];

export const GROUP_LABELS: Record<PriorityGroup, { title: string; action: string }> = {
  p1_buyer: { title: 'Priority 1: booked by the buyer, not yet spoken to', action: 'Call at once and try to hold the meeting now or today' },
  p1_setter: { title: 'Priority 1: booked by a setter, not yet spoken to', action: 'Reply in the handover thread; proof on the morning; reminder before the call' },
  p2: { title: 'Priority 2: follow-up meetings booked', action: 'Keep them engaged with the five-step nurture' },
  p3: { title: 'Priority 3: pipeline', action: 'Newest first; re-engagement once enough days have passed since the last call' },
  block_referrals: { title: 'Daily block, first: customers not yet asked for a referral', action: 'Referral follow-up: call first, then text' },
  block_unbooked: { title: 'Daily block, second: opted in and never booked', action: 'Outbound script, newest first' },
};

export type PriorityLead = {
  id: number;
  status: string;
  do_not_contact: boolean;
  closer_id: number | null;
  setter_id: number | null;
  opted_in_at: Date | string | null;
  created_at: Date | string;
  /** The latest contact of any kind: attempt, held or missed appointment. Null when never contacted. */
  last_contact_at: Date | string | null;
};

export type PriorityAppointment = {
  id: number;
  lead_id: number;
  closer_id: number | null;
  kind: string;
  booked_by: string;
  status: string;
  scheduled_at: Date | string;
  held_at?: Date | string | null;
};

export type PriorityEntry<L extends PriorityLead, A extends PriorityAppointment> = {
  group: PriorityGroup;
  lead: L;
  /** The scheduled appointment for groups 1 and 2; for the pipeline, a missed appointment being recovered, if any. */
  appointment: A | null;
  lastContactAt: Date | null;
  /** Pipeline only: the last call (held or missed appointment, else the last contact) the waiting period counts from. */
  lastCallAt: Date | null;
  /** Pipeline only: more than `reengageAfterDays` since the last call, so the re-engagement sequence applies. */
  reengage: boolean;
};

export type PriorityList<L extends PriorityLead, A extends PriorityAppointment> = Record<PriorityGroup, PriorityEntry<L, A>[]>;

const date = (value: Date | string | null | undefined): Date | null => (value == null ? null : value instanceof Date ? value : new Date(value));
const time = (value: Date | string | null | undefined): number => date(value)?.getTime() ?? 0;

/** Opted out or marked do not contact: never in any list. */
export const isContactable = (lead: Pick<PriorityLead, 'status' | 'do_not_contact'>) => !lead.do_not_contact && lead.status !== 'opted_out';

export function buildPriorityList<L extends PriorityLead, A extends PriorityAppointment>(input: {
  closerId: number;
  leads: readonly L[];
  /** Every appointment of those leads, any status. */
  appointments: readonly A[];
  /** Lead ids of customers who have a referral ask recorded. */
  referralAskedLeadIds: ReadonlySet<number> | readonly number[];
  /** How far back the pipeline goes (setting `pipeline_days`). */
  pipelineDays: number;
  /** Setting `reengage_after_days`: the source says "more than two weeks". */
  reengageAfterDays: number;
  zone: string;
  now: Date;
}): PriorityList<L, A> {
  const { closerId, now, zone } = input;
  const asked = input.referralAskedLeadIds instanceof Set ? input.referralAskedLeadIds : new Set(input.referralAskedLeadIds as readonly number[]);
  const list = Object.fromEntries(PRIORITY_GROUPS.map((group) => [group, []])) as unknown as PriorityList<L, A>;

  const byLead = new Map<number, A[]>();
  for (const appointment of input.appointments) {
    const items = byLead.get(appointment.lead_id) ?? [];
    items.push(appointment);
    byLead.set(appointment.lead_id, items);
  }
  const leads = new Map<number, L>();
  for (const lead of input.leads) if (isContactable(lead)) leads.set(lead.id, lead);

  // Priorities 1 and 2: this closer's scheduled appointments, soonest first.
  const scheduled = input.appointments
    .filter((a) => a.status === 'scheduled' && a.closer_id === closerId && leads.has(a.lead_id))
    .sort((a, b) => time(a.scheduled_at) - time(b.scheduled_at));
  for (const appointment of scheduled) {
    const lead = leads.get(appointment.lead_id) as L;
    const spoken = (byLead.get(lead.id) ?? []).some((a) => a.status === 'held' && a.closer_id === closerId);
    // A follow-up, or any meeting with a buyer this closer has already held a call with, is priority 2.
    // A first meeting the closer booked from their own outbound sits with the setter-booked ones.
    const group: PriorityGroup = appointment.kind === 'follow_up' || spoken ? 'p2' : appointment.booked_by === 'buyer' ? 'p1_buyer' : 'p1_setter';
    list[group].push({ group, lead, appointment, lastContactAt: date(lead.last_contact_at), lastCallAt: null, reengage: false });
  }
  const hasScheduled = new Set(scheduled.map((a) => a.lead_id));

  for (const lead of leads.values()) {
    if (hasScheduled.has(lead.id)) continue;
    const own = lead.closer_id === closerId || lead.setter_id === closerId;
    if (!own) continue;
    const appointments = byLead.get(lead.id) ?? [];
    const lastContactAt = date(lead.last_contact_at);

    if (lead.status === 'pipeline' && lead.closer_id === closerId) {
      // Priority 3: last contact within the look-back, newest first.
      const reference = lastContactAt ?? date(lead.created_at);
      if (!reference || dayDiff(reference, now, zone) > input.pipelineDays) continue;
      const calls = appointments
        .filter((a) => a.status === 'held' || a.status === 'no_show')
        .sort((a, b) => time(b.held_at ?? b.scheduled_at) - time(a.held_at ?? a.scheduled_at));
      const latest = calls[0] ?? null;
      const lastCallAt = latest ? date(latest.held_at ?? latest.scheduled_at) : reference;
      const reengage = lastCallAt !== null && dayDiff(lastCallAt, now, zone) > input.reengageAfterDays;
      list.p3.push({ group: 'p3', lead, appointment: latest && latest.status === 'no_show' ? latest : null, lastContactAt, lastCallAt, reengage });
    } else if (lead.status === 'won' && lead.closer_id === closerId) {
      if (!asked.has(lead.id)) list.block_referrals.push({ group: 'block_referrals', lead, appointment: null, lastContactAt, lastCallAt: null, reengage: false });
    } else if ((lead.status === 'new' || lead.status === 'working') && lead.opted_in_at !== null && appointments.length === 0) {
      list.block_unbooked.push({ group: 'block_unbooked', lead, appointment: null, lastContactAt, lastCallAt: null, reengage: false });
    }
  }

  list.p3.sort((a, b) => time(b.lastContactAt ?? b.lead.created_at) - time(a.lastContactAt ?? a.lead.created_at));
  list.block_referrals.sort((a, b) => time(b.lastContactAt ?? b.lead.created_at) - time(a.lastContactAt ?? a.lead.created_at));
  list.block_unbooked.sort((a, b) => time(b.lead.opted_in_at) - time(a.lead.opted_in_at));
  return list;
}
