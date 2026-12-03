// Database access for the closer workspace: appointments with their access rule,
// the priority list, what is due for a lead, and the contact timeline. Server-only.
import { forbidden, notFound } from 'next/navigation';
import type { AppointmentOwnership } from './appointments.ts';
import { canAccessAppointment } from './appointments.ts';
import type { SessionUser } from './auth.ts';
import { query } from './db.ts';
import type { Db } from './lead-data.ts';
import type { AttemptChannel, AttemptOutcome, LeadSource } from './leads.ts';
import { CHANNEL_LABELS, OUTCOME_LABELS, SOURCE_LABELS } from './leads.ts';
import type { PriorityAppointment, PriorityEntry, PriorityGroup, PriorityLead } from './priority.ts';
import { buildPriorityList, PRIORITY_GROUPS } from './priority.ts';
import type { SeqAttempt, SeqLeadAppointment, SeqMessage, SequenceStatus } from './sequences.ts';
import { leadSteps } from './sequences.ts';
import type { SequenceSettings } from './settings.ts';
import { getNumber, getSequenceSettings, getTimezone } from './settings.ts';
import { templateTitle } from './templates.ts';
import { formatDateTime } from './time.ts';

const pool: Db = { query: (text, params) => query(text, params) };

// ---------- appointments ----------

export type AppointmentFull = AppointmentOwnership & {
  id: number;
  lead_id: number;
  kind: string;
  booked_by: string;
  scheduled_at: Date;
  booked_at: Date;
  confirmed_at: Date | null;
  held_at: Date | null;
  outcome_at: Date | null;
  /** When the status was first recorded (migration 007); null for calls recorded before it. */
  status_at: Date | null;
  /** For a follow-up: the held call whose "next meeting" outcome booked it. */
  created_from_id: number | null;
  decision_makers_confirmed: boolean;
  status: string;
  outcome: string | null;
  offer_made: boolean | null;
  recording_url: string | null;
  closer_name: string | null;
  setter_name: string | null;
  closer_manager_id: number | null;
  setter_manager_id: number | null;
};

const APPOINTMENT_SELECT = `
  select a.id, a.lead_id, a.setter_id, a.closer_id, a.kind, a.booked_by, a.scheduled_at, a.booked_at, a.confirmed_at,
         a.held_at, a.outcome_at, a.status_at, a.created_from_id, a.decision_makers_confirmed, a.status, a.outcome, a.offer_made, a.recording_url,
         c.name as closer_name, s.name as setter_name, c.manager_id as closer_manager_id, s.manager_id as setter_manager_id
    from appointments a
    left join users c on c.id = a.closer_id
    left join users s on s.id = a.setter_id`;

export async function getAppointment(id: number, db: Db = pool): Promise<AppointmentFull | null> {
  const { rows } = await db.query(`${APPOINTMENT_SELECT} where a.id = $1`, [id]);
  return (rows[0] as AppointmentFull | undefined) ?? null;
}

/** For pages: the appointment, or 404 when it does not exist, or 403 when this user may not see it. */
export async function requireAppointment(user: SessionUser, idText: string): Promise<AppointmentFull> {
  if (!/^\d{1,15}$/.test(idText)) notFound();
  const appointment = await getAppointment(Number(idText));
  if (!appointment) notFound();
  if (!canAccessAppointment(user, appointment)) forbidden();
  return appointment;
}

/** Every appointment of a lead with the fields the sequences need, soonest first. */
export async function listLeadAppointments(leadId: number, db: Db = pool): Promise<AppointmentFull[]> {
  const { rows } = await db.query(`${APPOINTMENT_SELECT} where a.lead_id = $1 order by a.scheduled_at`, [leadId]);
  return rows as AppointmentFull[];
}

// ---------- what is due for one lead ----------

export type LeadSequence = {
  status: SequenceStatus;
  /** The appointment the due steps belong to (null for a pipeline lead with no call on record). */
  appointment: AppointmentFull | null;
  appointments: AppointmentFull[];
  settings: SequenceSettings;
  zone: string;
};

/** The due message steps for a lead, from its appointments, attempts and the message log. */
export async function loadLeadSequence(
  lead: { id: number; status: string; do_not_contact: boolean; created_at: Date },
  now: Date = new Date(),
  db: Db = pool,
): Promise<LeadSequence> {
  const [appointments, messages, attempts, settings, zone] = await Promise.all([
    listLeadAppointments(lead.id, db),
    db.query(`select template_key, appointment_id, sent_at from message_log where lead_id = $1`, [lead.id]),
    db.query(`select channel, outcome, at from contact_attempts where lead_id = $1 order by at`, [lead.id]),
    getSequenceSettings(),
    getTimezone(),
  ]);
  const attemptRows = attempts.rows as SeqAttempt[];
  const lastContactAt = attemptRows.length > 0 ? attemptRows[attemptRows.length - 1].at : null;
  const result = leadSteps({ lead, appointments, messages: messages.rows as SeqMessage[], attempts: attemptRows, lastContactAt, settings, zone, now });
  const appointment = result.appointment ? (appointments.find((a) => a.id === result.appointment?.id) ?? null) : null;
  return { status: result.status, appointment, appointments, settings, zone };
}

// ---------- the priority list ----------

export type BoardLead = PriorityLead & { name: string; company: string | null; phone: string | null; source: string; is_test: boolean };
export type BoardAppointment = PriorityAppointment & SeqLeadAppointment & { confirmed_at: Date | null; booked_at: Date };
export type BoardRow = PriorityEntry<BoardLead, BoardAppointment> & { due: SequenceStatus };
export type CloserBoard = { groups: Record<PriorityGroup, BoardRow[]>; pipelineDays: number; reengageAfterDays: number };

/** One closer's priority list, grouped and ordered by priority.ts, each row with what is due now. */
export async function loadCloserBoard(closerId: number, zone: string, now: Date = new Date()): Promise<CloserBoard> {
  const [pipelineDays, reengageAfterDays, settings] = await Promise.all([
    getNumber('pipeline_days'),
    getNumber('reengage_after_days'),
    getSequenceSettings(),
  ]);
  const leads = await query<BoardLead>(
    `select l.id, l.name, l.company, l.phone, l.source, l.status, l.do_not_contact, l.is_test, l.closer_id, l.setter_id,
            l.opted_in_at, l.created_at,
            greatest(
              (select max(at) from contact_attempts where lead_id = l.id),
              (select max(coalesce(held_at, scheduled_at)) from appointments where lead_id = l.id and status in ('held', 'no_show'))
            ) as last_contact_at
       from leads l
      where (l.closer_id = $1 or l.setter_id = $1)
        and not l.do_not_contact
        and l.status in ('new', 'working', 'set', 'pipeline', 'won')
      order by l.id desc
      limit 3000`,
    [closerId],
  );
  const ids = leads.rows.map((lead) => lead.id);
  const empty = Object.fromEntries(PRIORITY_GROUPS.map((group) => [group, [] as BoardRow[]])) as Record<PriorityGroup, BoardRow[]>;
  if (ids.length === 0) return { groups: empty, pipelineDays, reengageAfterDays };

  const [appointments, asks, messages, attempts] = await Promise.all([
    query<BoardAppointment>(
      `select id, lead_id, closer_id, kind, booked_by, status, scheduled_at, booked_at, confirmed_at, held_at
         from appointments where lead_id = any($1::bigint[])`,
      [ids],
    ),
    query<{ customer_lead_id: number }>(`select distinct customer_lead_id from referral_asks where customer_lead_id = any($1::bigint[])`, [ids]),
    query<SeqMessage & { lead_id: number }>(
      `select lead_id, template_key, appointment_id, sent_at from message_log where lead_id = any($1::bigint[])`,
      [ids],
    ),
    query<SeqAttempt & { lead_id: number }>(
      `select lead_id, channel, outcome, at from contact_attempts where lead_id = any($1::bigint[]) and channel = 'call' order by at`,
      [ids],
    ),
  ]);
  const list = buildPriorityList({
    closerId,
    leads: leads.rows,
    appointments: appointments.rows,
    referralAskedLeadIds: new Set(asks.rows.map((row) => row.customer_lead_id)),
    pipelineDays,
    reengageAfterDays,
    zone,
    now,
  });

  const group = <T extends { lead_id: number }>(rows: T[]) => {
    const map = new Map<number, T[]>();
    for (const row of rows) map.set(row.lead_id, [...(map.get(row.lead_id) ?? []), row]);
    return map;
  };
  const appointmentsBy = group(appointments.rows);
  const messagesBy = group(messages.rows);
  const attemptsBy = group(attempts.rows);
  const callNow: SequenceStatus = { sequence: null, callNow: true, due: [], note: null, summary: 'Call now' };

  for (const key of PRIORITY_GROUPS) {
    empty[key] = list[key].map((entry) => {
      if (key === 'block_referrals') return { ...entry, due: { ...callNow, summary: 'Call now: referral follow-up' } };
      if (key === 'block_unbooked') return { ...entry, due: { ...callNow, summary: 'Call now: outbound script' } };
      const { status } = leadSteps({
        lead: entry.lead,
        appointments: appointmentsBy.get(entry.lead.id) ?? [],
        messages: messagesBy.get(entry.lead.id) ?? [],
        attempts: attemptsBy.get(entry.lead.id) ?? [],
        lastContactAt: entry.lastContactAt,
        settings,
        zone,
        now,
      });
      return { ...entry, due: status };
    });
  }
  return { groups: empty, pipelineDays, reengageAfterDays };
}

// ---------- contact timeline ----------

export type TimelineItem = { key: string; at: Date; title: string; detail?: string | null; by?: string | null };

function duration(seconds: number | null): string {
  if (!seconds) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} min ${String(s).padStart(2, '0')} s` : `${s} s`;
}

/** Everything that has happened with a lead, newest first: attempts, messages marked sent, bookings and calls. */
export async function loadTimeline(
  lead: { id: number; source: string; opted_in_at: Date | null; created_at: Date },
  zone: string,
): Promise<TimelineItem[]> {
  const [attempts, messages, appointments] = await Promise.all([
    query<{ id: number; channel: string; outcome: string; duration_seconds: number | null; note: string | null; at: Date; user_name: string | null }>(
      `select a.id, a.channel, a.outcome, a.duration_seconds, a.note, a.at, u.name as user_name
         from contact_attempts a left join users u on u.id = a.user_id where a.lead_id = $1`,
      [lead.id],
    ),
    query<{ id: number; template_key: string; sent_at: Date; user_name: string | null }>(
      `select m.id, m.template_key, m.sent_at, u.name as user_name
         from message_log m left join users u on u.id = m.user_id where m.lead_id = $1`,
      [lead.id],
    ),
    listLeadAppointments(lead.id),
  ]);
  const items: TimelineItem[] = [
    ...attempts.rows.map((a) => ({
      key: `a${a.id}`,
      at: a.at,
      title: [CHANNEL_LABELS[a.channel as AttemptChannel] ?? a.channel, OUTCOME_LABELS[a.outcome as AttemptOutcome] ?? a.outcome, duration(a.duration_seconds)]
        .filter(Boolean)
        .join(' · '),
      detail: a.note,
      by: a.user_name,
    })),
    ...messages.rows.map((m) => ({ key: `m${m.id}`, at: m.sent_at, title: `Message marked as sent · ${templateTitle(m.template_key)}`, by: m.user_name })),
    ...appointments.map((a) => ({
      key: `p${a.id}`,
      at: a.booked_at,
      title: `${a.kind === 'follow_up' ? 'Follow-up' : 'Appointment'} booked for ${formatDateTime(a.scheduled_at, zone)}${a.closer_name ? ` with ${a.closer_name}` : ''}`,
      detail: `Booked by the ${a.booked_by}`,
    })),
    ...appointments
      .filter((a) => a.held_at)
      .map((a) => ({ key: `h${a.id}`, at: a.held_at as Date, title: `Call held${a.outcome ? ` · outcome: ${a.outcome.replace('_', ' ')}` : ''}`, by: a.closer_name })),
    ...appointments
      .filter((a) => a.status === 'no_show' || a.status === 'cancelled')
      .map((a) => ({ key: `x${a.id}`, at: a.scheduled_at, title: a.status === 'no_show' ? 'No-show' : 'Appointment cancelled' })),
    ...(lead.opted_in_at ? [{ key: 'optin', at: lead.opted_in_at, title: 'Opted in' }] : []),
    { key: 'created', at: lead.created_at, title: `Lead added (${SOURCE_LABELS[lead.source as LeadSource] ?? lead.source})` },
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime());
}
