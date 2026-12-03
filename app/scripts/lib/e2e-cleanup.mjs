// Removes what the smoke scripts create: the users they invite or hire, the leads and applicants
// they add, and the records hanging off them. Used by the seed (so a re-seed starts clean) and by
// each smoke script when it finishes (so repeated runs do not pile up deactivated users).
// Everything a smoke script creates carries an address starting `e2e` at example.test.
import pg from 'pg';
import { databaseHost, isLocalHost, pgConfig } from './pg-config.mjs';

const E2E = `e2e%@example.test`;

/** Run inside the caller's transaction or on a plain client. Returns how many users and leads went. */
export async function removeE2ERecords(client) {
  const leads = await client.query(`delete from leads where email like $1`, [E2E]);
  await client.query(`delete from applicants where email like $1`, [E2E]);
  await client.query(`delete from invites where email like $1`, [E2E]);
  // Sessions, reset links, ramp records, cohort memberships and daily records go with the user.
  const users = await client.query(`delete from users where email like $1`, [E2E]);
  await client.query(`delete from login_attempts where email like $1 or email like 'nobody-%@example.test'`, [E2E]);
  // Audit entries whose record is gone.
  await client.query(
    `delete from audit_log a
      where (a.entity = 'lead' and not exists (select 1 from leads l where l.id = a.entity_id))
         or (a.entity = 'appointment' and not exists (select 1 from appointments p where p.id = a.entity_id))
         or (a.entity = 'user' and not exists (select 1 from users u where u.id = a.entity_id))`,
  );
  return { users: users.rowCount ?? 0, leads: leads.rowCount ?? 0 };
}

/** For the smoke scripts: connect to the local development database, clean up, disconnect. Never throws. */
export async function cleanupE2E() {
  try {
    const config = pgConfig();
    if (process.env.NODE_ENV === 'production' || !isLocalHost(databaseHost(config.connectionString))) return null;
    const client = new pg.Client(config);
    await client.connect();
    try {
      return await removeE2ERecords(client);
    } finally {
      await client.end().catch(() => {});
    }
  } catch (err) {
    console.error(`Clean-up skipped: ${err.message ?? err}`);
    return null;
  }
}
