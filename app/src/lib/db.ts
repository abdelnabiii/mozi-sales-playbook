// Single pooled connection to Postgres. Server-only: never import from a client component.
import pg from 'pg';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';

// bigint (int8) columns, which is every id, come back as JavaScript numbers.
pg.types.setTypeParser(20, (value) => Number(value));

type GlobalWithPool = typeof globalThis & { __salesPool?: pg.Pool };
const globalForPool = globalThis as GlobalWithPool;

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]' || hostname === '';
}

function createPool(): pg.Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const local = isLocalHost(new URL(connectionString).hostname);
  return new pg.Pool({
    connectionString,
    // TLS for any host that is not local (Neon requires it).
    ssl: local ? false : { rejectUnauthorized: true },
    max: local ? 10 : 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

// Kept on globalThis so dev hot reload and separate server bundles share one pool.
export function getPool(): pg.Pool {
  if (!globalForPool.__salesPool) globalForPool.__salesPool = createPool();
  return globalForPool.__salesPool;
}

/** Run one parameterised statement. Always pass values through `params`, never by string building. */
export function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params);
}

/** First row or null. */
export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const result = await query<T>(text, params);
  return result.rows[0] ?? null;
}

/** Run `fn` inside a transaction; rolls back if it throws. Use `client.query` inside. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
