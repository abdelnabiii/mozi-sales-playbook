// The rules behind the sign-in limit and the intake limit. Pure: the counting is done in the
// database by auth.ts and the intake route; these functions decide. Every figure here is the app's
// own default, not a figure from the source.

/** The client address a proxy reports: the first address in `x-forwarded-for`, or a constant when there is none. */
export const UNKNOWN_ADDRESS = 'unknown';
export function clientAddress(forwardedFor: string | null | undefined): string {
  const first = (forwardedFor ?? '').split(',')[0]?.trim() ?? '';
  return first === '' ? UNKNOWN_ADDRESS : first.slice(0, 100);
}

// ---------- sign-in ----------

export const LOGIN_LIMITS = {
  windowMinutes: 15,
  /** Failed attempts for one email from one client address before that address is locked out. */
  perEmailAndAddress: 5,
  /** Failed attempts for one email from every address together before the email is locked for everyone. */
  perEmail: 50,
} as const;

export type LoginCounts = {
  /** Failures for this email from this address in the window, since that address last signed in. */
  fromAddress: number;
  /** Failures for this email from any address in the window, since anyone last signed in to it. */
  forEmail: number;
};

/**
 * May this address try this email? Someone who knows an address can lock out only their own
 * client address; the person signing in from elsewhere is not affected. The higher ceiling across
 * all addresses still slows an attack spread over many addresses.
 */
export function loginAllowed(counts: LoginCounts): boolean {
  return counts.fromAddress < LOGIN_LIMITS.perEmailAndAddress && counts.forEmail < LOGIN_LIMITS.perEmail;
}

// ---------- intake ----------

/** Calls per token and client address when the settings are empty. The app's own defaults. */
export const INTAKE_LIMIT_DEFAULTS = { perMinute: 60, perHour: 600 } as const;
export type IntakeLimits = { perMinute: number; perHour: number; perMinuteIsDefault: boolean; perHourIsDefault: boolean };

export function parseIntakeLimits(raw: Record<string, string | undefined>): IntakeLimits {
  const read = (key: string): number | null => {
    const text = (raw[key] ?? '').trim();
    return /^\d{1,6}$/.test(text) && Number(text) > 0 ? Number(text) : null;
  };
  const minute = read('intake.limit_per_minute');
  const hour = read('intake.limit_per_hour');
  return {
    perMinute: minute ?? INTAKE_LIMIT_DEFAULTS.perMinute,
    perHour: hour ?? INTAKE_LIMIT_DEFAULTS.perHour,
    perMinuteIsDefault: minute === null,
    perHourIsDefault: hour === null,
  };
}

export type IntakeWindow = { count: number; oldest: Date | null };

/**
 * Is another intake call allowed? When it is not, `retryAfterSeconds` is how long until the oldest
 * call in the full window leaves it (at least one second), for the Retry-After header.
 */
export function intakeDecision(input: { minute: IntakeWindow; hour: IntakeWindow; limits: Pick<IntakeLimits, 'perMinute' | 'perHour'>; now: Date }): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const wait = (window: IntakeWindow, seconds: number) =>
    Math.max(1, Math.ceil(((window.oldest?.getTime() ?? input.now.getTime()) + seconds * 1000 - input.now.getTime()) / 1000));
  const waits: number[] = [];
  if (input.minute.count >= input.limits.perMinute) waits.push(wait(input.minute, 60));
  if (input.hour.count >= input.limits.perHour) waits.push(wait(input.hour, 3600));
  return waits.length === 0 ? { allowed: true } : { allowed: false, retryAfterSeconds: Math.max(...waits) };
}
