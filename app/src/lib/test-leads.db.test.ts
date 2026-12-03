// A test lead's activity changes no metric. This one runs against a real database, because the
// thing under test is SQL: the shared metric queries, each of which must leave out a lead marked
// is_test together with its attempts, appointments, sales and referral asks.
//
// It uses the local test database (TEST_DATABASE_URL, default salesapp_test on localhost) and is
// skipped, with the reason, when that database cannot be reached or is not migrated to 007.
// It creates its own users and leads and removes them afterwards.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';

const TEST_URL = process.env.TEST_DATABASE_URL ?? 'postgres://salesapp:salesapp@localhost:5432/salesapp_test';
process.env.DATABASE_URL = TEST_URL;

async function unavailable(): Promise<string | null> {
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(TEST_URL)) return 'TEST_DATABASE_URL is not a local database';
  const client = new pg.Client({ connectionString: TEST_URL, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    const { rows } = await client.query(`select 1 from schema_migrations where name = '007_gaps.sql'`);
    return rows.length === 0 ? 'the test database is not migrated to 007 (run npm run db:migrate against it)' : null;
  } catch (err) {
    return `the test database is not available (${err instanceof Error ? err.message : 'no connection'})`;
  } finally {
    await client.end().catch(() => {});
  }
}

const skip = await unavailable();
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const HOUR = 3_600_000;
const now = new Date();
const ago = (hours: number) => new Date(now.getTime() - hours * HOUR);
const range = { start: ago(48), end: new Date(now.getTime() + HOUR) };

type Ids = { setter: number; closer: number; real: number; test: number };
let ids: Ids;
let db: typeof import('./db.ts');

/** Give one lead a full funnel's worth of activity: dials, a conversation, a set, a held call with an offer, a sale and a referral ask. */
async function addActivity(leadId: number, setter: number, closer: number): Promise<void> {
  const q = db.query;
  await q(`insert into contact_attempts (lead_id, user_id, channel, outcome, duration_seconds, at) values ($1, $2, 'call', 'no_answer', null, $3), ($1, $2, 'call', 'connected', 40, $4), ($1, $2, 'call', 'conversation', 300, $5)`, [leadId, setter, ago(5), ago(4.5), ago(4)]);
  const appt = await q<{ id: number }>(
    `insert into appointments (lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, booked_at, decision_makers_confirmed, status, outcome, offer_made, held_at, outcome_at)
     values ($1, $2, $3, 'first', 'setter', $4, $5, true, 'held', 'closed', true, $4, $4) returning id`,
    [leadId, setter, closer, ago(2), ago(3.5)],
  );
  await q(`insert into sales (lead_id, appointment_id, closer_id, setter_id, amount, self_generated, closed_at) values ($1, $2, $3, $4, 5000, false, $5)`, [leadId, appt.rows[0].id, closer, setter, ago(2)]);
  await q(`insert into referral_asks (customer_lead_id, closer_id, on_call, asked_at, names_received) values ($1, $2, true, $3, 2)`, [leadId, closer, ago(2)]);
  // A second booking, missed, and one the closer set for themselves: no-shows and self-sets count too.
  await q(
    `insert into appointments (lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, booked_at, decision_makers_confirmed, status)
     values ($1, $2, $3, 'follow_up', 'closer', $4, $5, true, 'no_show'), ($1, null, $3, 'first', 'closer', $6, $7, true, 'cancelled')`,
    [leadId, setter, closer, ago(1), ago(2), ago(0.5), ago(0.4)],
  );
}

/** Every figure the shared metric queries give for the two people, as one comparable value. */
async function snapshot(): Promise<unknown> {
  const metrics = await import('./metrics.ts');
  const team = await import('./team-metrics.ts');
  const board = await import('./leaderboard.ts');
  const caps = await import('./ramp-caps.ts');
  const pool = await import('./closer-pool-data.ts');
  const people = [ids.setter, ids.closer];
  const funnel = await metrics.funnelMetrics(people, range.start, range.end);
  const cube = await team.bucketedCounts(people, [range]);
  const mine = (rows: { id: number }[]) => rows.filter((row) => people.includes(row.id));
  return {
    funnel: people.map((id) => funnel.get(id)),
    cube: [...people, team.TEAM].flatMap((id) => (['all', 'inbound', 'outbound'] as const).map((segment) => cube.get(id, 0, segment))),
    speedAll: await team.speedToLead(null, range),
    speedSetter: await team.speedToLead([ids.setter], range),
    bookingAll: await team.bookingWindow(null, range),
    bookingPeople: await team.bookingWindow(people, range),
    closers: mine(await board.leaderboard('closer', range, range)),
    setters: mine(await board.leaderboard('setter', range, range)),
    lifetime: [await board.lifetimeSales(ids.setter), await board.lifetimeSales(ids.closer)],
    extras: [await metrics.userDayExtras(ids.setter, range.start, range.end), await metrics.userDayExtras(ids.closer, range.start, range.end)],
    capCounts: [await caps.capCountsToday(ids.setter, 'UTC', now), await caps.capCountsToday(ids.closer, 'UTC', now)],
    pool: await pool.countCloserPool(24, now),
  };
}

before(async () => {
  if (skip) return;
  db = await import('./db.ts');
  const user = async (role: string) =>
    (await db.query<{ id: number }>(`insert into users (email, name, password_hash, roles) values ($1, $2, 'x', $3) returning id`, [`dbtest.${role}.${stamp}@example.test`, `DB test ${role}`, [role]])).rows[0].id;
  const lead = async (name: string, isTest: boolean) =>
    (await db.query<{ id: number }>(
      `insert into leads (name, email, source, status, setter_id, opted_in_at, is_test, created_at, updated_at) values ($1, $2, 'opt_in', 'working', $3, $4, $5, $4, $4) returning id`,
      [name, `dbtest.${name}.${stamp}@example.test`, ids.setter, ago(6), isTest],
    )).rows[0].id;
  ids = { setter: await user('setter'), closer: await user('closer'), real: 0, test: 0 };
  ids.real = await lead('real', false);
  ids.test = await lead('test', true);
});

after(async () => {
  if (skip || !db) return;
  await db.query(`delete from leads where email like $1`, [`dbtest.%.${stamp}@example.test`]);
  await db.query(`delete from users where email like $1`, [`dbtest.%.${stamp}@example.test`]);
  await db.getPool().end();
});

test("a test lead's attempts, appointments, sales and referral asks change no metric", { skip: skip ?? false }, async () => {
  // A real lead with real activity, so every figure starts above zero and a missing exclusion would show.
  await addActivity(ids.real, ids.setter, ids.closer);
  const baseline = (await snapshot()) as { funnel: { dials: number; closes: number; revenue: number }[]; closers: { month: number }[] };
  assert.equal(baseline.funnel[0].dials, 3);
  assert.equal(baseline.funnel[1].closes, 1);
  assert.equal(baseline.funnel[1].revenue, 5000);
  assert.equal(baseline.closers[0].month, 1);

  // The same activity again, on the test lead. Nothing may move.
  await addActivity(ids.test, ids.setter, ids.closer);
  assert.deepEqual(await snapshot(), baseline);

  // The proof that the comparison can fail: unmark the lead and its activity counts.
  await db.query(`update leads set is_test = false where id = $1`, [ids.test]);
  const counted = (await snapshot()) as typeof baseline;
  assert.equal(counted.funnel[0].dials, 6);
  assert.equal(counted.funnel[1].closes, 2);
  assert.equal(counted.funnel[1].revenue, 10000);
  assert.equal(counted.closers[0].month, 2);
  assert.notDeepEqual(counted, baseline);

  // Marked again, the figures are back where they were.
  await db.query(`update leads set is_test = true where id = $1`, [ids.test]);
  assert.deepEqual(await snapshot(), baseline);
});

test('a test lead is never in the closer pool, and take next lead never hands one out', { skip: skip ?? false }, async () => {
  const pool = await import('./closer-pool-data.ts');
  const poolLead = async (name: string, isTest: boolean, optedInHoursAgo: number) =>
    (await db.query<{ id: number }>(
      `insert into leads (name, email, source, status, opted_in_at, is_test, created_at, updated_at) values ($1, $2, 'opt_in', 'new', $3, $4, $3, $3) returning id`,
      [name, `dbtest.${name}.${stamp}@example.test`, ago(optedInHoursAgo), isTest],
    )).rows[0].id;
  const before = await pool.countCloserPool(24, now);
  // The test lead opted in most recently, so it would be first if it were allowed in.
  const real = await poolLead('poolreal', false, 0.02);
  const fake = await poolLead('pooltest', true, 0.01);
  assert.equal(await pool.countCloserPool(24, now), before + 1);
  assert.equal(await pool.takeFromCloserPool(ids.closer, 24, now), real);
  assert.equal(await pool.countCloserPool(24, now), before);
  // Whatever else is in this database, the test lead is never the one handed out.
  assert.notEqual(await pool.takeFromCloserPool(ids.closer, 24, now), fake);
  const untouched = await db.query<{ closer_id: number | null }>(`select closer_id from leads where id = $1`, [fake]);
  assert.equal(untouched.rows[0].closer_id, null);
});

test('the closer pool leaves out a lead a setter worked in the last N hours, and one that ever had an appointment', { skip: skip ?? false }, async () => {
  const pool = await import('./closer-pool-data.ts');
  const add = async (name: string) =>
    (await db.query<{ id: number }>(
      `insert into leads (name, email, source, status, setter_id, opted_in_at, created_at, updated_at) values ($1, $2, 'opt_in', 'working', $3, $4, $4, $4) returning id`,
      [name, `dbtest.${name}.${stamp}@example.test`, ids.setter, ago(100)],
    )).rows[0].id;
  const before = await pool.countCloserPool(24, now);
  const worked = await add('worked');
  const booked = await add('booked');
  const idle = await add('idle');
  await db.query(`insert into contact_attempts (lead_id, user_id, channel, outcome, at) values ($1, $2, 'call', 'no_answer', $3)`, [worked, ids.setter, ago(2)]);
  await db.query(`insert into contact_attempts (lead_id, user_id, channel, outcome, at) values ($1, $2, 'call', 'no_answer', $3)`, [idle, ids.setter, ago(30)]);
  await db.query(`insert into appointments (lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, status) values ($1, $2, null, 'first', 'setter', $3, 'cancelled')`, [booked, ids.setter, ago(50)]);
  assert.equal(await pool.countCloserPool(24, now), before + 1);
  // With a shorter idle time the lead worked two hours ago qualifies as well.
  assert.equal(await pool.countCloserPool(1, now), before + 2);
});
