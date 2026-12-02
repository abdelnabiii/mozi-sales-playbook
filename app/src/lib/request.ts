// Helpers that read the current request. Server-only.
import { headers } from 'next/headers';

/** The public origin of this request, for building links to copy (invites, intake URL). */
export async function getOrigin(): Promise<string> {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const proto = h.get('x-forwarded-proto')?.split(',')[0].trim() ?? (local ? 'http' : 'https');
  return `${proto}://${host}`;
}
