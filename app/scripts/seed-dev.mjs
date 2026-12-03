// Development data only: one user per role, sample leads for every screen, eight weeks of
// history for the manager tools (scripts/lib/seed-history.mjs), and applicants, a cohort, a coaching
// plan and a promotion review for stage 3 (scripts/lib/seed-stage3.mjs). Safe to run repeatedly.
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { removeE2ERecords } from './lib/e2e-cleanup.mjs';
import { databaseHost, isLocalHost, pgConfig } from './lib/pg-config.mjs';
import { seedHistory } from './lib/seed-history.mjs';
import { seedStage3 } from './lib/seed-stage3.mjs';

const config = pgConfig();
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed: NODE_ENV is production.');
  process.exit(1);
}
if (!isLocalHost(databaseHost(config.connectionString))) {
  console.error('Refusing to seed: the database host is not localhost.');
  process.exit(1);
}

const PASSWORD = 'devpassword1';
const USERS = [
  { email: 'exec@example.test', name: 'Erin Exec', roles: ['exec'], managed: false },
  { email: 'manager@example.test', name: 'Morgan Manager', roles: ['manager'], managed: false },
  { email: 'setter@example.test', name: 'Sam Setter', roles: ['setter'], managed: true },
  { email: 'closer@example.test', name: 'Casey Closer', roles: ['closer'], managed: true },
  { email: 'both@example.test', name: 'Blake Both', roles: ['setter', 'closer'], managed: true },
];

// ---------- sample leads ----------

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(Date.now() - ms);

// owner: 'setter' | 'both' | null (unassigned). `calls` are [how long ago, outcome, seconds].
// Times are relative to now so the queue always has leads due, overdue and finished.
const LEADS = [
  // Unassigned new opt-ins: the pool "take next lead" draws from.
  { n: 1, name: 'Avery Stone', company: 'Stone Joinery', source: 'opt_in', detail: 'Spring guide', owner: null, status: 'new', started: 50 * 60 * 1000 },
  { n: 2, name: 'Jordan Reed', company: null, source: 'opt_in', detail: 'Spring guide', owner: null, status: 'new', started: 35 * 60 * 1000 },
  { n: 3, name: 'Riley Hart', company: 'Hart and Co', source: 'opt_in', detail: 'Webinar', owner: null, status: 'new', started: 20 * 60 * 1000, tier: '1' },
  { n: 4, name: 'Quinn Mercer', company: null, source: 'cold_list', detail: 'Trade directory', owner: null, status: 'new', started: 2 * DAY, optIn: false },
  // The setter: new today, and every stage of the cadence.
  { n: 5, name: 'Taylor Brooks', company: 'Brooks Fitness', source: 'opt_in', detail: 'Spring guide', owner: 'setter', status: 'new', started: 15 * 60 * 1000, tier: '1' },
  { n: 6, name: 'Morgan Ellis', company: null, source: 'opt_in', detail: 'Webinar', owner: 'setter', status: 'working', started: 3 * HOUR, calls: [[2.5 * HOUR, 'no_answer']], sent: ['opt_in_text'] },
  { n: 7, name: 'Casey Flynn', company: 'Flynn Motors', source: 'opt_in', detail: 'Spring guide', owner: 'setter', status: 'working', started: 1 * DAY + 2 * HOUR, calls: [[1 * DAY + 1.9 * HOUR, 'no_answer'], [1 * DAY + HOUR, 'no_answer'], [1 * DAY, 'connected', 45]], sent: ['opt_in_text', 'day1_email', 'day1_text'] },
  { n: 8, name: 'Jamie Cole', company: null, source: 'opt_in', detail: 'Webinar', owner: 'setter', status: 'working', started: 2 * DAY + HOUR, calls: [[2 * DAY + 0.9 * HOUR, 'no_answer'], [2 * DAY, 'no_answer'], [2 * DAY - HOUR, 'no_answer'], [1 * DAY + 2 * HOUR, 'no_answer'], [1 * DAY, 'no_answer']], sent: ['opt_in_text', 'day1_email', 'day1_text'], tier: '2' },
  { n: 9, name: 'Drew Palmer', company: 'Palmer Dental', source: 'opt_in', detail: 'Spring guide', owner: 'setter', status: 'working', started: 6 * DAY, calls: [[6 * DAY - HOUR, 'no_answer'], [5 * DAY, 'no_answer']], sent: ['opt_in_text'] },
  { n: 10, name: 'Robin Vance', company: null, source: 'cold_list', detail: 'Trade directory', owner: 'setter', status: 'working', started: 9 * DAY, optIn: false, calls: [[9 * DAY - HOUR, 'no_answer'], [9 * DAY - 2 * HOUR, 'no_answer'], [9 * DAY - 3 * HOUR, 'no_answer'], [8 * DAY, 'no_answer'], [8 * DAY - HOUR, 'no_answer'], [7 * DAY, 'no_answer'], [6 * DAY, 'no_answer']] },
  { n: 11, name: 'Sasha Lane', company: 'Lane Studio', source: 'referral', detail: 'Referred by a customer', owner: 'setter', status: 'working', started: 4 * HOUR, optIn: false, calls: [[3 * HOUR, 'conversation', 260]], qual: ['yes', 'unknown', 'yes', 'yes'] },
  { n: 12, name: 'Alex Winter', company: 'Winter Legal', source: 'opt_in', detail: 'Webinar', owner: 'setter', status: 'set', started: 2 * DAY, calls: [[2 * DAY - HOUR, 'no_answer'], [1 * DAY, 'conversation', 420]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: 20, closer: 'closer' }, sent: ['opt_in_text', 'day1_email', 'day1_text'], handover: true, tier: '1' },
  { n: 13, name: 'Charlie Frost', company: null, source: 'walk_in', detail: 'Open day', owner: 'setter', status: 'set', started: 1 * DAY, optIn: false, calls: [[20 * HOUR, 'conversation', 300]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: 4, closer: 'both' }, handover: true },
  { n: 14, name: 'Devon Shaw', company: 'Shaw Plumbing', source: 'opt_in', detail: 'Spring guide', owner: 'setter', status: 'won', started: 20 * DAY, calls: [[20 * DAY - HOUR, 'conversation', 380]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: -18 * 24, closer: 'closer', held: 'closed' }, sale: 4200, tier: '1' },
  { n: 15, name: 'Emery Nash', company: null, source: 'opt_in', detail: 'Webinar', owner: 'setter', status: 'lost', started: 15 * DAY, calls: [[15 * DAY - HOUR, 'connected', 90], [14 * DAY, 'conversation', 200]], qual: ['no', 'yes', 'yes', 'no'] },
  { n: 16, name: 'Finley Ward', company: 'Ward Catering', source: 'cold_list', detail: 'Trade directory', owner: 'setter', status: 'unqualified', started: 12 * DAY, optIn: false, calls: [[12 * DAY - HOUR, 'conversation', 240]], qual: ['no', 'yes', 'no', 'unknown'], dealBreaker: 'Logistics: outside the area served.' },
  { n: 17, name: 'Harper Quinn', company: null, source: 'opt_in', detail: 'Spring guide', owner: 'setter', status: 'opted_out', started: 8 * DAY, calls: [[8 * DAY - HOUR, 'opted_out']], dnc: true },
  { n: 18, name: 'Indigo Marsh', company: 'Marsh Accounting', source: 'opt_in', detail: 'Webinar', owner: 'setter', status: 'pipeline', started: 25 * DAY, calls: [[25 * DAY - HOUR, 'conversation', 330]], qual: ['yes', 'yes', 'yes', 'no'], appointment: { inHours: -22 * 24, closer: 'closer', held: 'pipeline' } },
  // The person who is both setter and closer.
  { n: 19, name: 'Jules Barker', company: 'Barker Print', source: 'opt_in', detail: 'Spring guide', owner: 'both', status: 'new', started: 25 * 60 * 1000 },
  { n: 20, name: 'Kendall Price', company: null, source: 'opt_in', detail: 'Webinar', owner: 'both', status: 'working', started: 1 * DAY + 3 * HOUR, calls: [[1 * DAY + 2 * HOUR, 'no_answer'], [1 * DAY + HOUR, 'no_answer'], [1 * DAY, 'no_answer']], sent: ['opt_in_text', 'day1_email', 'day1_text'] },
  { n: 21, name: 'Logan Pryce', company: 'Pryce Roofing', source: 'referral', detail: 'Referred by a customer', owner: 'both', status: 'working', started: 5 * DAY, optIn: false, calls: [[5 * DAY - HOUR, 'no_answer']], referredBy: 14 },
  { n: 22, name: 'Marley Dunn', company: null, source: 'walk_in', detail: 'Trade show', owner: 'both', status: 'set', started: 3 * DAY, optIn: false, calls: [[3 * DAY - HOUR, 'conversation', 510]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: 26, closer: 'both' }, selfClose: true, handover: true },
  { n: 23, name: 'Noel Archer', company: 'Archer Events', source: 'opt_in', detail: 'Spring guide', owner: 'both', status: 'won', started: 30 * DAY, calls: [[30 * DAY - HOUR, 'conversation', 400]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: -28 * 24, closer: 'both', held: 'closed' }, selfClose: true, sale: 3600 },
  { n: 24, name: 'Oakley Tate', company: null, source: 'import', detail: 'Old enquiries', owner: 'both', status: 'lost', started: 40 * DAY, optIn: false, calls: [[40 * DAY - HOUR, 'wrong_number']] },
  { n: 25, name: 'Parker Lowe', company: 'Lowe Garden Design', source: 'import', detail: 'Old enquiries', owner: 'both', status: 'working', started: 3 * HOUR, optIn: false, calls: [[2 * HOUR, 'connected', 70]], tier: '3' },
  // ---------- the closer workspace: every group of the priority list ----------
  // Priority 1, booked by the buyer: rung once with no answer, so the first confirmation text (T1) is due.
  { n: 26, name: 'Quincy Abbott', company: 'Abbott Surveying', source: 'opt_in', detail: 'Booking page', owner: 'setter', status: 'set', started: 5 * HOUR, qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: 30, closer: 'closer', bookedBy: 'buyer', bookedAgo: 3 * HOUR }, closerCalls: [[2.9 * HOUR, 'no_answer']] },
  { n: 27, name: 'Reese Calder', company: null, source: 'opt_in', detail: 'Booking page', owner: 'setter', status: 'set', started: 90 * 60 * 1000, qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: 28, closer: 'closer', bookedBy: 'buyer', bookedAgo: 40 * 60 * 1000 } },
  // Priority 1, booked by a setter (as is Alex Winter above).
  { n: 28, name: 'Shiloh Bennett', company: 'Bennett Flooring', source: 'opt_in', detail: 'Webinar', owner: 'setter', status: 'set', started: 1 * DAY, calls: [[23 * HOUR, 'conversation', 350]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: 22, closer: 'closer' }, handover: true },
  // Priority 2: a first call held, the follow-up booked by the closer.
  { n: 29, name: 'Tatum Hughes', company: 'Hughes Lettings', source: 'opt_in', detail: 'Spring guide', owner: 'setter', status: 'set', started: 6 * DAY, calls: [[6 * DAY - HOUR, 'conversation', 300]], qual: ['yes', 'no', 'yes', 'yes'], appointment: { inHours: -2 * 24, closer: 'closer', held: 'next_meeting' }, followUp: { inHours: 2 * 24 + 3 } },
  // Priority 3: pipeline. One recent (waiting), one no-show from yesterday, one too old to list.
  { n: 30, name: 'Umber Collins', company: null, source: 'opt_in', detail: 'Webinar', owner: 'setter', status: 'pipeline', started: 8 * DAY, calls: [[8 * DAY - HOUR, 'conversation', 280]], qual: ['yes', 'yes', 'yes', 'no'], appointment: { inHours: -5 * 24, closer: 'closer', held: 'pipeline' } },
  { n: 31, name: 'Vesper Doyle', company: 'Doyle Marine', source: 'opt_in', detail: 'Spring guide', owner: 'setter', status: 'pipeline', started: 3 * DAY, calls: [[3 * DAY - HOUR, 'conversation', 240]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: -26, closer: 'closer', status: 'no_show' } },
  { n: 32, name: 'Wren Ibarra', company: null, source: 'import', detail: 'Old enquiries', owner: 'setter', status: 'pipeline', started: 100 * DAY, optIn: false, calls: [[95 * DAY, 'conversation', 200]], appointment: { inHours: -90 * 24, closer: 'closer', held: 'pipeline' } },
  // Daily block, first: Devon Shaw above has not been asked. This customer has, so is not listed.
  { n: 33, name: 'Xavi Jensen', company: 'Jensen Optics', source: 'referral', detail: 'Referred by a customer', owner: 'setter', status: 'won', started: 12 * DAY, optIn: false, calls: [[12 * DAY - HOUR, 'conversation', 420]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: -10 * 24, closer: 'closer', held: 'closed' }, sale: 2800, referralAsk: 1 },
  // Daily block, second: opted in, cadence run without a booking, passed to the closer's outbound block.
  { n: 34, name: 'Yara Kemp', company: null, source: 'opt_in', detail: 'Spring guide', owner: 'setter', closerOwner: 'closer', status: 'working', started: 6 * DAY, calls: [[6 * DAY - HOUR, 'no_answer'], [6 * DAY - 2 * HOUR, 'no_answer'], [6 * DAY - 3 * HOUR, 'no_answer'], [5 * DAY, 'no_answer'], [5 * DAY - HOUR, 'no_answer'], [4 * DAY, 'no_answer'], [3 * DAY, 'no_answer']], sent: ['opt_in_text', 'day1_email', 'day1_text', 'day3_email', 'day3_text'] },
  { n: 35, name: 'Zane Lindqvist', company: 'Lindqvist Audio', source: 'opt_in', detail: 'Webinar', owner: 'setter', closerOwner: 'closer', status: 'working', started: 9 * DAY, calls: [[9 * DAY - HOUR, 'no_answer'], [9 * DAY - 2 * HOUR, 'no_answer'], [9 * DAY - 3 * HOUR, 'no_answer'], [8 * DAY, 'no_answer'], [8 * DAY - HOUR, 'no_answer'], [7 * DAY, 'no_answer'], [6 * DAY, 'no_answer']], sent: ['opt_in_text', 'day1_email', 'day1_text', 'day3_email', 'day3_text'] },
  // A missed follow-up for pipeline inspection: the first call was held three days ago with the
  // setter-closer, who booked the next meeting; its time passed three hours ago and nothing was recorded.
  { n: 37, name: 'Blair Henley', company: 'Henley Framing', source: 'opt_in', detail: 'Webinar', owner: 'both', status: 'set', started: 7 * DAY, calls: [[7 * DAY - HOUR, 'conversation', 310]], qual: ['yes', 'yes', 'yes', 'yes'], appointment: { inHours: -3 * 24, closer: 'both', held: 'next_meeting' }, selfClose: true, followUp: { inHours: -3 } },
  // Opted out while booked with the closer: appears in no group.
  { n: 36, name: 'Ash Morrow', company: null, source: 'opt_in', detail: 'Webinar', owner: 'setter', closerOwner: 'closer', status: 'opted_out', started: 4 * DAY, calls: [[4 * DAY - HOUR, 'opted_out']], dnc: true },
];

async function seedLeads(client, ids) {
  // Sample leads from an earlier run. What the smoke tests left behind (users, leads, applicants,
  // invites) is removed first, so repeated runs never pile up deactivated users.
  await removeE2ERecords(client);
  await client.query(`delete from leads where email like 'seed.%@example.test'`);
  // Corrections, cap overrides and the gap settings back to how migration 007 leaves them.
  await client.query(`delete from audit_log`);
  await client.query(`delete from ramp_cap_overrides`);
  await client.query(
    `update settings set value = case when key in ('closer_pool_enabled', 'ramp.enforce_caps') then 'true' else '' end
      where key in ('closer_pool_enabled', 'closer_pool_idle_hours', 'ramp.enforce_caps', 'intake.limit_per_minute', 'intake.limit_per_hour')`,
  );
  await client.query(`delete from login_attempts where email like '%@example.test'`);
  // Daily records left by the smoke tests for the seed users.
  await client.query(`delete from daily_checklists where user_id = any($1)`, [Object.values(ids)]);
  await client.query(`delete from eod_reports where user_id = any($1)`, [Object.values(ids)]);
  await client.query(`delete from reset_tokens where user_id = any($1)`, [Object.values(ids)]);
  const owner = { setter: ids['setter@example.test'], both: ids['both@example.test'], closer: ids['closer@example.test'] };
  const leadIds = {};
  for (const l of LEADS) {
    const started = ago(l.started);
    const optedIn = l.optIn === false ? null : started;
    const setterId = l.owner ? owner[l.owner] : null;
    const closerId = l.appointment ? owner[l.appointment.closer] : l.closerOwner ? owner[l.closerOwner] : null;
    const num = String(l.n).padStart(2, '0');
    const { rows } = await client.query(
      `insert into leads (name, email, phone, company, source, source_detail, tier, status, setter_id, closer_id,
                          referred_by_lead_id, opted_in_at, do_not_contact, created_by, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15) returning id`,
      [l.name, `seed.lead${num}@example.test`, `+44 20 7946 01${num}`, l.company, l.source, l.detail, l.tier ?? null, l.status,
        setterId, closerId, l.referredBy ? leadIds[l.referredBy] : null, optedIn, Boolean(l.dnc), ids['manager@example.test'], started],
    );
    const leadId = rows[0].id;
    leadIds[l.n] = leadId;
    for (const [msAgo, outcome, seconds] of l.calls ?? []) {
      await client.query(
        `insert into contact_attempts (lead_id, user_id, channel, outcome, duration_seconds, at) values ($1, $2, 'call', $3, $4, $5)`,
        [leadId, setterId, outcome, seconds ?? null, ago(msAgo)],
      );
    }
    for (const key of l.sent ?? []) {
      await client.query(`insert into message_log (lead_id, user_id, template_key, sent_at) values ($1, $2, $3, $4)`, [leadId, setterId, key, started]);
    }
    if (l.qual) {
      await client.query(
        `insert into qualifications (lead_id, budget, authority, need, timing, deal_breaker, user_id) values ($1, $2, $3, $4, $5, $6, $7)`,
        [leadId, ...l.qual, l.dealBreaker ?? null, setterId],
      );
    }
    if (l.appointment) {
      const at = new Date(Date.now() + l.appointment.inHours * HOUR);
      const booked = ago(l.appointment.bookedAgo ?? Math.min(l.started, Math.max(HOUR, l.started - 2 * HOUR)));
      const held = l.appointment.held;
      const apptStatus = l.appointment.status ?? (held ? 'held' : 'scheduled');
      const bookedBy = l.appointment.bookedBy ?? (l.selfClose ? 'closer' : 'setter');
      const { rows: appt } = await client.query(
        `insert into appointments (lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, booked_at,
                                   decision_makers_confirmed, status, outcome, offer_made, held_at, outcome_at)
         values ($1, $2, $3, 'first', $4, $5, $6, true, $7, $8, $9, $10, $10) returning id`,
        [leadId, setterId, closerId, bookedBy, at, booked, apptStatus, held ?? null, held ? true : null, held ? at : null],
      );
      for (const [msAgo, outcome] of l.closerCalls ?? []) {
        await client.query(
          `insert into contact_attempts (lead_id, user_id, channel, outcome, at) values ($1, $2, 'call', $3, $4)`,
          [leadId, closerId, outcome, ago(msAgo)],
        );
      }
      if (l.followUp) {
        // The first call was held and the closer booked the next meeting before hanging up.
        await client.query(
          `insert into appointments (lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, booked_at, decision_makers_confirmed, status, created_from_id)
           values ($1, $2, $3, 'follow_up', 'closer', $4, $5, true, 'scheduled', $6)`,
          [leadId, setterId, closerId, new Date(Date.now() + l.followUp.inHours * HOUR), at, appt[0].id],
        );
        await client.query(
          `insert into call_notes (lead_id, appointment_id, author_id, situation, goal, obstacle, objections, approach, next_step, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [leadId, appt[0].id, closerId, 'Sample note: numbers confirmed on the call.', 'The outcome they want, in their words.', 'A second decision maker has to join.',
            'Wants the partner to hear it first.', 'Needs reassurance; bring the matching customer story.', 'Follow-up booked; partner attending.', at],
        );
      }
      if (l.referralAsk !== undefined) {
        await client.query(
          `insert into referral_asks (customer_lead_id, closer_id, on_call, asked_at, names_received) values ($1, $2, true, $3, $4)`,
          [leadId, closerId, at, l.referralAsk],
        );
      }
      if (l.handover) {
        await client.query(
          `insert into message_log (lead_id, appointment_id, user_id, template_key, sent_at) values ($1, $2, $3, 'setter_handover', $4)`,
          [leadId, appt[0].id, setterId, booked],
        );
      }
      await client.query(
        `insert into call_notes (lead_id, author_id, situation, goal, obstacle, objections, approach, next_step, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [leadId, setterId, 'Sample note: where they are now, who decides, funding confirmed.', 'The outcome they want, in their words.',
          'What is in the way and what they have tried.', 'not established', 'not established', 'Call booked; pre-education asset sent.', booked],
      );
      if (l.sale) {
        await client.query(
          `insert into sales (lead_id, appointment_id, closer_id, setter_id, amount, self_generated, closed_at) values ($1, $2, $3, $4, $5, $6, $7)`,
          [leadId, appt[0].id, closerId, setterId, l.sale, Boolean(l.selfClose), at],
        );
      }
    }
  }
  return LEADS.length;
}

const client = new pg.Client(config);
try {
  await client.connect();
  await client.query('begin');
  const hash = await bcrypt.hash(PASSWORD, 10);
  const ids = {};
  for (const u of USERS) {
    const { rows } = await client.query(
      `insert into users (email, name, password_hash, roles, active)
       values ($1, $2, $3, $4, true)
       on conflict (email) do update
         set name = excluded.name, password_hash = excluded.password_hash,
             roles = excluded.roles, active = true
       returning id`,
      [u.email, u.name, hash, u.roles],
    );
    ids[u.email] = rows[0].id;
  }
  const managerId = ids['manager@example.test'];
  for (const u of USERS.filter((x) => x.managed)) {
    await client.query('update users set manager_id = $1 where id = $2', [managerId, ids[u.email]]);
  }
  await client.query(`delete from login_attempts where email = any($1)`, [USERS.map((u) => u.email)]);
  const leadCount = await seedLeads(client, ids);
  const historyCount = await seedHistory(client, ids);
  const stage3 = await seedStage3(client, ids);
  await client.query('commit');
  console.log(`Seeded ${USERS.length} users (password: ${PASSWORD}):`);
  for (const u of USERS) console.log(`  ${u.email}  [${u.roles.join(', ')}]`);
  console.log(`Seeded ${leadCount} sample leads (emails seed.*@example.test).`);
  console.log(`Seeded ${historyCount} history leads over eight weeks, with reports, scorecards, one-to-ones, huddles and cleared gates.`);
  console.log(`Seeded ${stage3.applicants} applicants across every hiring stage, one cohort mid-bootcamp, one coaching plan, one promotion review and the playbook's six ladder titles.`);
} catch (err) {
  await client.query('rollback').catch(() => {});
  console.error(err.message ?? err);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
