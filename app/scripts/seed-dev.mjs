// Development data only: one user per role. Safe to run repeatedly.
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { databaseHost, isLocalHost, pgConfig } from './lib/pg-config.mjs';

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
  await client.query('commit');
  console.log(`Seeded ${USERS.length} users (password: ${PASSWORD}):`);
  for (const u of USERS) console.log(`  ${u.email}  [${u.roles.join(', ')}]`);
} catch (err) {
  await client.query('rollback').catch(() => {});
  console.error(err.message ?? err);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
