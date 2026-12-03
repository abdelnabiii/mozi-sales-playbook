// Lead intake: a web form or an advertising tool posts a new opt-in here.
//   POST /api/intake?token=...   (JSON, form-encoded or multipart fields)
// No session: the token in the address is the credential (Admin, Settings shows it).
// Calls are limited per token and client address; over the limit the answer is 429 with Retry-After.
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from '@/lib/db';
import { findDuplicateLead, insertLead, lockLeadInserts } from '@/lib/lead-data';
import { cleanEmail, isValidEmail, isValidPhone } from '@/lib/leads';
import { intakeCallerHash, intakeWindows, recordAttempt } from '@/lib/public-limit';
import { clientAddress, intakeDecision, parseIntakeLimits } from '@/lib/rate-limits';
import { getAllSettings, getIntakeToken } from '@/lib/settings';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 16 * 1024;

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Compare in constant time. Hashing first makes the two inputs the same length. */
function tokenMatches(given: string, expected: string): boolean {
  if (expected === '') return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Read at most MAX_BODY_BYTES; null when the body is larger. */
async function readBody(request: Request): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** The posted fields as text, whatever the encoding. Null when the body cannot be read as fields. */
async function readFields(contentType: string, body: Uint8Array): Promise<Record<string, string> | null> {
  const type = contentType.toLowerCase();
  const out: Record<string, string> = {};
  try {
    if (type.includes('application/json')) {
      const data: unknown = JSON.parse(new TextDecoder().decode(body));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      for (const [key, value] of Object.entries(data)) {
        if (typeof value === 'string' || typeof value === 'number') out[key.toLowerCase()] = String(value);
      }
      return out;
    }
    if (type.includes('multipart/form-data')) {
      const form = await new Response(body.slice().buffer as ArrayBuffer, { headers: { 'Content-Type': contentType } }).formData();
      for (const [key, value] of form.entries()) if (typeof value === 'string') out[key.toLowerCase()] = value;
      return out;
    }
    if (type.includes('application/x-www-form-urlencoded') || type === '') {
      for (const [key, value] of new URLSearchParams(new TextDecoder().decode(body))) out[key.toLowerCase()] = value;
      return out;
    }
  } catch {
    return null;
  }
  return null;
}

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value));

const IntakeInput = z.object({
  name: z.string().trim().min(1, 'name is required').max(200),
  email: optional(254),
  phone: optional(40),
  company: optional(200),
  source_detail: optional(200),
});

export async function POST(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  if (!tokenMatches(token, await getIntakeToken())) return json(401, { error: 'Invalid token.' });

  // The limit is per token and client address, counted in the database so it holds across server
  // instances. Every call with a valid token counts, whatever its body. Only a keyed hash is stored.
  const callerKey = intakeCallerHash(token, clientAddress(request.headers.get('x-forwarded-for')));
  const [windows, settings] = await Promise.all([intakeWindows(callerKey), getAllSettings()]);
  const decision = intakeDecision({ ...windows, limits: parseIntakeLimits(settings), now: new Date() });
  if (!decision.allowed) {
    return Response.json(
      { error: 'Too many requests. Try again later.', retry_after_seconds: decision.retryAfterSeconds },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(decision.retryAfterSeconds) } },
    );
  }
  await recordAttempt('intake', callerKey, null, true);

  const body = await readBody(request);
  if (body === null) return json(413, { error: 'The request body is too large.' });
  const fields = await readFields(request.headers.get('content-type') ?? '', body);
  if (fields === null) {
    return json(400, { error: 'Send JSON or form-encoded fields: name, email, phone, company, source_detail.' });
  }

  const pick = (...names: string[]) => names.map((name) => fields[name]).find((value) => value !== undefined && value.trim() !== '') ?? '';
  const parsed = IntakeInput.safeParse({
    name: pick('name', 'full_name', 'fullname') || [pick('first_name', 'firstname'), pick('last_name', 'lastname')].filter(Boolean).join(' '),
    email: pick('email', 'email_address'),
    phone: pick('phone', 'phone_number', 'telephone', 'mobile'),
    company: pick('company', 'organisation', 'organization'),
    source_detail: pick('source_detail', 'campaign', 'utm_campaign'),
  });
  const errors: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? 'body')] ??= issue.message;
    return json(400, { error: 'Invalid input.', fields: errors });
  }
  const input = parsed.data;
  const email = cleanEmail(input.email);
  if (email && !isValidEmail(email)) errors.email = 'email is not valid';
  if (input.phone && !isValidPhone(input.phone)) errors.phone = 'phone is not valid';
  if (!email && !input.phone) errors.email = 'give an email or a phone';
  if (Object.keys(errors).length > 0) return json(400, { error: 'Invalid input.', fields: errors });

  const result = await withTransaction(async (client) => {
    await lockLeadInserts(client);
    const existing = await findDuplicateLead(email, input.phone, client);
    if (existing !== null) return { id: existing, created: false };
    const id = await insertLead(
      {
        name: input.name,
        email,
        phone: input.phone,
        company: input.company,
        source: 'opt_in',
        source_detail: input.source_detail,
        tier: null,
        notes: null,
        opted_in_at: new Date(),
      },
      client,
    );
    return { id, created: true };
  });

  return json(result.created ? 201 : 200, { id: result.id, created: result.created });
}
