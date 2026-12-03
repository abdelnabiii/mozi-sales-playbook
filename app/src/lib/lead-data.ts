// Database access for leads, shared by the leads pages, the setter queue, the
// intake endpoint and the closer workspace. Server-only. The access
// rule itself is in leads.ts; every caller checks it.
import { forbidden, notFound } from 'next/navigation';
import type { SessionUser } from './auth.ts';
import type { QualificationTests, TestValue } from './booking.ts';
import { query, queryOne } from './db.ts';
import type { LeadSource, Tier } from './leads.ts';
import { canAccessLead, phoneKey } from './leads.ts';
import type { QueueAttempt, QueueInput } from './queue.ts';
import { notTestLead } from './test-leads.ts';
import { dayBounds } from './time.ts';

/** Anything with a pg-style query method: the pool wrapper below or a transaction client. */
export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> }; // eslint-disable-line @typescript-eslint/no-explicit-any
const pool: Db = { query: (text, params) => query(text, params) };

export type LeadRecord = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string;
  source_detail: string | null;
  tier: string | null;
  status: string;
  setter_id: number | null;
  closer_id: number | null;
  referred_by_lead_id: number | null;
  opted_in_at: Date | null;
  do_not_contact: boolean;
  /** A practice or demonstration record: shown with a "Test" badge and left out of every metric. */
  is_test: boolean;
  /** The status the lead had when it opted out, kept so a reversal can restore it. */
  status_before_opt_out: string | null;
  notes: string | null;
  created_by: number | null;
  created_at: Date;
  updated_at: Date;
  setter_name: string | null;
  closer_name: string | null;
  setter_manager_id: number | null;
  closer_manager_id: number | null;
  referred_by_name: string | null;
};

/** One lead with its owners' names and manager ids (which canAccessLead needs), or null. */
export async function getLead(id: number, db: Db = pool): Promise<LeadRecord | null> {
  const { rows } = await db.query(
    `select l.*, s.name as setter_name, c.name as closer_name,
            s.manager_id as setter_manager_id, c.manager_id as closer_manager_id,
            r.name as referred_by_name
       from leads l
       left join users s on s.id = l.setter_id
       left join users c on c.id = l.closer_id
       left join leads r on r.id = l.referred_by_lead_id
      where l.id = $1`,
    [id],
  );
  return (rows[0] as LeadRecord | undefined) ?? null;
}

/** For pages: the lead, or the 404 page when it does not exist, or the 403 page when this user may not see it. */
export async function requireLead(user: SessionUser, idText: string): Promise<LeadRecord> {
  if (!/^\d{1,15}$/.test(idText)) notFound();
  const lead = await getLead(Number(idText));
  if (!lead) notFound();
  if (!canAccessLead(user, lead)) forbidden();
  return lead;
}

/** For actions: the lead when it exists and this user may see it, otherwise null. */
export async function getLeadIfAllowed(user: SessionUser, id: number, db: Db = pool): Promise<LeadRecord | null> {
  const lead = await getLead(id, db);
  return lead && canAccessLead(user, lead) ? lead : null;
}

/** The id of an existing lead with the same email or the same phone digits, or null. */
export async function findDuplicateLead(
  email: string | null,
  phone: string | null,
  db: Db = pool,
  exceptId: number | null = null,
): Promise<number | null> {
  const digits = phoneKey(phone);
  if (!email && !digits) return null;
  const { rows } = await db.query(
    `select id from leads
      where (($1::text is not null and lower(email) = $1::text)
          or ($2::text is not null and phone is not null and regexp_replace(phone, '[^0-9]', '', 'g') = $2::text))
        and ($3::bigint is null or id <> $3::bigint)
      order by id limit 1`,
    [email ? email.toLowerCase() : null, digits, exceptId],
  );
  return rows[0]?.id ?? null;
}

export type NewLead = {
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: LeadSource;
  source_detail: string | null;
  tier: Tier | null;
  notes: string | null;
  setter_id?: number | null;
  closer_id?: number | null;
  referred_by_lead_id?: number | null;
  /** Set for leads that opted in; the cadence then starts from this time. */
  opted_in_at?: Date | null;
  created_by?: number | null;
  is_test?: boolean;
};

export async function insertLead(lead: NewLead, db: Db = pool): Promise<number> {
  const { rows } = await db.query(
    `insert into leads (name, email, phone, company, source, source_detail, tier, notes,
                        setter_id, closer_id, referred_by_lead_id, opted_in_at, created_by, is_test)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     returning id`,
    [
      lead.name,
      lead.email,
      lead.phone,
      lead.company,
      lead.source,
      lead.source_detail,
      lead.tier,
      lead.notes,
      lead.setter_id ?? null,
      lead.closer_id ?? null,
      lead.referred_by_lead_id ?? null,
      lead.opted_in_at ?? null,
      lead.created_by ?? null,
      lead.is_test ?? false,
    ],
  );
  return rows[0].id as number;
}

/** Leads are de-duplicated under one lock so two requests at once cannot both insert the same person. */
export async function lockLeadInserts(db: Db): Promise<void> {
  await db.query(`select pg_advisory_xact_lock(hashtext('leads.insert'))`);
}

export type Person = { id: number; name: string };

/** Active people holding the role, for "assign to" lists. */
export async function listPeople(role: 'setter' | 'closer'): Promise<Person[]> {
  const { rows } = await query<Person>(
    `select id, name from users where active and $1 = any(roles) order by lower(name)`,
    [role],
  );
  return rows;
}

export async function isActiveWithRole(userId: number, role: 'setter' | 'closer', db: Db = pool): Promise<boolean> {
  const { rows } = await db.query(`select 1 from users where id = $1 and active and $2 = any(roles)`, [userId, role]);
  return rows.length > 0;
}

export type QualificationRecord = QualificationTests & {
  deal_breaker: string | null;
  notes: string | null;
  updated_at: Date;
  user_name: string | null;
};

export async function getQualification(leadId: number, db: Db = pool): Promise<QualificationRecord | null> {
  const { rows } = await db.query(
    `select q.budget, q.authority, q.need, q.timing, q.deal_breaker, q.notes, q.updated_at, u.name as user_name
       from qualifications q left join users u on u.id = q.user_id
      where q.lead_id = $1`,
    [leadId],
  );
  return (rows[0] as QualificationRecord | undefined) ?? null;
}

export const testsOf = (q: QualificationRecord | null): QualificationTests | null =>
  q ? { budget: q.budget as TestValue, authority: q.authority as TestValue, need: q.need as TestValue, timing: q.timing as TestValue } : null;

export type AppointmentRecord = {
  id: number;
  lead_id: number;
  setter_id: number | null;
  closer_id: number | null;
  kind: string;
  booked_by: string;
  scheduled_at: Date;
  booked_at: Date;
  confirmed_at: Date | null;
  decision_makers_confirmed: boolean;
  status: string;
  outcome: string | null;
  closer_name: string | null;
  setter_name: string | null;
};

export async function listAppointments(leadId: number): Promise<AppointmentRecord[]> {
  const { rows } = await query<AppointmentRecord>(
    `select a.id, a.lead_id, a.setter_id, a.closer_id, a.kind, a.booked_by, a.scheduled_at, a.booked_at,
            a.confirmed_at, a.decision_makers_confirmed, a.status, a.outcome,
            c.name as closer_name, s.name as setter_name
       from appointments a
       left join users c on c.id = a.closer_id
       left join users s on s.id = a.setter_id
      where a.lead_id = $1
      order by a.scheduled_at desc`,
    [leadId],
  );
  return rows;
}

export type NewAppointment = {
  lead_id: number;
  setter_id: number | null;
  closer_id: number;
  kind: 'first' | 'follow_up';
  booked_by: 'setter' | 'buyer' | 'closer';
  scheduled_at: Date;
  decision_makers_confirmed: boolean;
};

/** Insert the appointment only. The caller validates with booking.ts and updates the lead in the same transaction. */
export async function insertAppointment(appointment: NewAppointment, db: Db): Promise<number> {
  const { rows } = await db.query(
    `insert into appointments (lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, decision_makers_confirmed)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      appointment.lead_id,
      appointment.setter_id,
      appointment.closer_id,
      appointment.kind,
      appointment.booked_by,
      appointment.scheduled_at,
      appointment.decision_makers_confirmed,
    ],
  );
  return rows[0].id as number;
}

export type CallNoteRecord = {
  id: number;
  lead_id: number;
  appointment_id: number | null;
  author_id: number | null;
  author_name: string | null;
  situation: string | null;
  goal: string | null;
  obstacle: string | null;
  objections: string | null;
  next_step: string | null;
  approach: string | null;
  created_at: Date;
};

/** Call notes for a lead, newest first; pass an appointment id to get only that call's notes. */
export async function listCallNotes(leadId: number, appointmentId?: number): Promise<CallNoteRecord[]> {
  const { rows } = await query<CallNoteRecord>(
    `select n.id, n.lead_id, n.appointment_id, n.author_id, u.name as author_name,
            n.situation, n.goal, n.obstacle, n.objections, n.next_step, n.approach, n.created_at
       from call_notes n left join users u on u.id = n.author_id
      where n.lead_id = $1 and ($2::bigint is null or n.appointment_id = $2::bigint)
      order by n.created_at desc, n.id desc`,
    [leadId, appointmentId ?? null],
  );
  return rows;
}

// ---------- the setter queue ----------

export type QueueLead = {
  id: number;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: string;
  status: string;
  do_not_contact: boolean;
  is_test: boolean;
  opted_in_at: Date | null;
  created_at: Date;
  setter_id: number | null;
  setter_name: string | null;
};

/**
 * Open leads (new or working, contactable) matching `where`, each with its
 * attempts and the keys of messages already sent, ready for buildSetterQueue().
 * `where` is a condition on alias `l` using $1.. for `params`.
 */
export async function loadQueueItems(where: { sql: string; params: unknown[] }): Promise<QueueInput<QueueLead>[]> {
  const leads = await query<QueueLead>(
    `select l.id, l.name, l.company, l.email, l.phone, l.source, l.status, l.do_not_contact, l.is_test,
            l.opted_in_at, l.created_at, l.setter_id, s.name as setter_name
       from leads l left join users s on s.id = l.setter_id
      where l.status in ('new', 'working') and not l.do_not_contact and ${where.sql}
      order by coalesce(l.opted_in_at, l.created_at)
      limit 2000`,
    where.params,
  );
  const ids = leads.rows.map((lead) => lead.id);
  if (ids.length === 0) return [];
  const [attempts, messages] = await Promise.all([
    query<QueueAttempt & { lead_id: number }>(
      `select lead_id, channel, outcome, at from contact_attempts where lead_id = any($1::bigint[]) order by at`,
      [ids],
    ),
    query<{ lead_id: number; template_key: string }>(
      `select lead_id, template_key from message_log where lead_id = any($1::bigint[])`,
      [ids],
    ),
  ]);
  const attemptsBy = new Map<number, QueueAttempt[]>();
  for (const row of attempts.rows) {
    const list = attemptsBy.get(row.lead_id) ?? [];
    list.push({ channel: row.channel, outcome: row.outcome, at: row.at });
    attemptsBy.set(row.lead_id, list);
  }
  const sentBy = new Map<number, string[]>();
  for (const row of messages.rows) {
    const list = sentBy.get(row.lead_id) ?? [];
    list.push(row.template_key);
    sentBy.set(row.lead_id, list);
  }
  return leads.rows.map((lead) => ({
    lead,
    attempts: attemptsBy.get(lead.id) ?? [],
    sentKeys: sentBy.get(lead.id) ?? [],
  }));
}

export type SetterCounters = { connects: number; conversations: number; sets: number };

/**
 * Today's numbers for one person, by the team's calendar day: calls answered
 * (connected or conversation), conversations, and first appointments set. Test leads are left out.
 */
export async function setterCountersToday(userId: number, zone: string, now: Date = new Date()): Promise<SetterCounters> {
  const { start, end } = dayBounds(now, zone);
  const row = await queryOne<SetterCounters>(
    `select
       (select count(*)::int from contact_attempts c
         where ${notTestLead('c')} and c.user_id = $1 and c.channel = 'call' and c.outcome in ('connected', 'conversation') and c.at >= $2 and c.at < $3) as connects,
       (select count(*)::int from contact_attempts c
         where ${notTestLead('c')} and c.user_id = $1 and c.channel = 'call' and c.outcome = 'conversation' and c.at >= $2 and c.at < $3) as conversations,
       (select count(*)::int from appointments a
         where ${notTestLead('a')} and a.setter_id = $1 and a.kind = 'first' and a.booked_by = 'setter' and a.booked_at >= $2 and a.booked_at < $3) as sets`,
    [userId, start, end],
  );
  return row ?? { connects: 0, conversations: 0, sets: 0 };
}

/** New leads with no setter that can still be contacted: the pool "take next lead" draws from. */
export async function countUnassignedNew(): Promise<number> {
  const row = await queryOne<{ n: number }>(
    `select count(*)::int as n from leads where setter_id is null and status = 'new' and not do_not_contact`,
  );
  return row?.n ?? 0;
}

/**
 * Give the oldest unassigned new lead to this setter and return its id, or
 * null when the pool is empty. Safe when two setters press at once.
 */
export async function assignNextLead(setterId: number): Promise<number | null> {
  const row = await queryOne<{ id: number }>(
    `update leads set setter_id = $1, updated_at = now()
      where id = (
        select id from leads
         where setter_id is null and status = 'new' and not do_not_contact
         order by coalesce(opted_in_at, created_at), id
         limit 1
         for update skip locked)
      returning id`,
    [setterId],
  );
  return row?.id ?? null;
}
