// Shared by the scripts: load .env.local and build pg connection options.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadEnv() {
  if (process.env.DATABASE_URL) return;
  for (const name of ['.env.local', '.env']) {
    const file = path.join(appRoot, name);
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

export function isLocalHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]' || hostname === '';
}

export function databaseHost(connectionString) {
  return new URL(connectionString).hostname;
}

// TLS for any host that is not local (Neon requires it).
export function pgConfig() {
  loadEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env.local or export it.');
    process.exit(1);
  }
  const local = isLocalHost(databaseHost(connectionString));
  return { connectionString, ssl: local ? false : { rejectUnauthorized: true } };
}
