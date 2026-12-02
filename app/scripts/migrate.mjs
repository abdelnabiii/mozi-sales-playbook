// Applies pending migrations from db/migrations in file-name order.
// Each migration runs in its own transaction and is recorded in schema_migrations.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { appRoot, pgConfig } from './lib/pg-config.mjs';

const dir = path.join(appRoot, 'db', 'migrations');
const client = new pg.Client(pgConfig());

try {
  await client.connect();
  // One migrator at a time.
  await client.query('select pg_advisory_lock(727274001)');
  await client.query(`
    create table if not exists schema_migrations (
      name       text primary key,
      applied_at timestamptz not null default now()
    )`);
  const applied = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));
  const files = readdirSync(dir).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(dir, file), 'utf8');
    process.stdout.write(`Applying ${file} ... `);
    try {
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into schema_migrations (name) values ($1)', [file]);
      await client.query('commit');
      console.log('done');
      count += 1;
    } catch (err) {
      await client.query('rollback');
      console.log('failed');
      throw err;
    }
  }
  console.log(count === 0 ? 'No pending migrations.' : `Applied ${count} migration(s).`);
} catch (err) {
  console.error(err.message ?? err);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
