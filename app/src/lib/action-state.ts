// The value every Server Action used with useActionState returns.
import type { ZodError } from 'zod';

export type ActionState<T = undefined> = {
  ok: boolean;
  /** A message for the whole form. */
  message?: string;
  /** Messages keyed by field name. */
  errors?: Record<string, string>;
  data?: T;
};

export const initialState: ActionState<never> = { ok: false };

export function fail(message: string, errors?: Record<string, string>): ActionState<never> {
  return { ok: false, message, errors };
}

/** First zod message per top-level field. */
export function fieldErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_');
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

export function invalid(error: ZodError): ActionState<never> {
  return { ok: false, message: 'Check the highlighted fields.', errors: fieldErrors(error) };
}
