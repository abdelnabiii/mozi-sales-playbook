// Optional email sending through the Resend HTTP API, with `fetch` and no email dependency.
// Nothing is sent unless both RESEND_API_KEY and EMAIL_FROM are set. A failure never breaks the
// action that asked for the email: the caller always shows the link to copy and says what happened.
// Message bodies and links are never logged. Server-only (no framework imports, so it is tested directly).

export type EmailEnv = { RESEND_API_KEY?: string; EMAIL_FROM?: string };
export type EmailMessage = { to: string; subject: string; text: string };
/** `sent`: the provider accepted it. `not_configured`: nothing was attempted. `failed`: attempted and refused or unreachable. */
export type EmailResult = { status: 'sent' } | { status: 'not_configured' } | { status: 'failed' };

const RESEND_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 8000;

/** Is email sending configured? Both variables must be set. */
export function emailConfigured(env: EmailEnv = process.env as EmailEnv): boolean {
  return Boolean(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim());
}

type Deps = { env?: EmailEnv; fetch?: typeof fetch; log?: (message: string) => void };

/** Send one plain-text email. Never throws. */
export async function sendEmail(message: EmailMessage, deps: Deps = {}): Promise<EmailResult> {
  const env = deps.env ?? (process.env as EmailEnv);
  if (!emailConfigured(env)) return { status: 'not_configured' };
  const send = deps.fetch ?? fetch;
  const log = deps.log ?? ((text: string) => console.error(text));
  try {
    const response = await send(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${(env.RESEND_API_KEY as string).trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: (env.EMAIL_FROM as string).trim(), to: [message.to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return { status: 'sent' };
    // The status code only: never the body, the recipient or the link.
    log(`Email could not be sent: the provider answered ${response.status}.`);
    return { status: 'failed' };
  } catch (err) {
    log(`Email could not be sent: ${err instanceof Error ? err.name : 'request failed'}.`);
    return { status: 'failed' };
  }
}

/** What the screen says after the link is created. The link is shown to copy in every case. */
export function emailOutcomeText(result: EmailResult, to: string): string {
  if (result.status === 'sent') return `An email with the link was sent to ${to}.`;
  if (result.status === 'failed') return 'The email could not be sent, copy the link and send it yourself.';
  return 'No email was sent: email sending is not configured. Copy the link and send it yourself.';
}

const sign = (company: string) => (company ? `\n\n${company}` : '');

export function inviteEmail(input: { name: string; link: string; days: number; company: string }): { subject: string; text: string } {
  return {
    subject: input.company ? `Your invitation to the ${input.company} sales system` : 'Your invitation to the sales system',
    text: `Hello ${input.name},\n\nYou have been invited to the sales system. Open this link to set your password and sign in:\n\n${input.link}\n\nThe link works once and is valid for ${input.days} days.${sign(input.company)}`,
  };
}

export function resetEmail(input: { name: string; link: string; hours: number; company: string }): { subject: string; text: string } {
  return {
    subject: 'Set a new password',
    text: `Hello ${input.name},\n\nA password reset was started for your account. Open this link to set a new password:\n\n${input.link}\n\nThe link works once and is valid for ${input.hours} hours. Your current password keeps working until you use it.${sign(input.company)}`,
  };
}

export function surveyEmail(input: { name: string; link: string; company: string }): { subject: string; text: string } {
  return {
    subject: 'Your bootcamp survey',
    text: `Hello ${input.name},\n\nPlease answer the short bootcamp survey. Your answers go to your manager only. This private link needs no sign-in and works once:\n\n${input.link}${sign(input.company)}`,
  };
}
