// The server-only key that signs the public form token. It lives in the settings table under a
// `secret.` key, which getAllSettings() never returns and setSettings() refuses to write, so it is
// never exposed through the settings screens or to the client. Generated on first use. Server-only.
import { randomBytes } from 'node:crypto';
import { query } from './db.ts';

const KEY = 'secret.form_token_key';
type GlobalWithKey = typeof globalThis & { __salesFormKey?: string };
const globalForKey = globalThis as GlobalWithKey;

/** The signing key: read once per process; created, by whichever instance gets there first, when there is none. */
export async function getFormTokenKey(): Promise<string> {
  if (globalForKey.__salesFormKey) return globalForKey.__salesFormKey;
  // Two instances starting at once both try to insert; one wins, and both then read the same value.
  await query(`insert into settings (key, value) values ($1, $2) on conflict (key) do nothing`, [KEY, randomBytes(32).toString('hex')]);
  const { rows } = await query<{ value: string }>(`select value from settings where key = $1`, [KEY]);
  const value = rows[0]?.value ?? '';
  if (value.length < 32) throw new Error('The form token key could not be read.');
  globalForKey.__salesFormKey = value;
  return value;
}
