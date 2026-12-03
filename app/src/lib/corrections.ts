// Correcting a recorded call, and reversing an opt-out. Pure: the rules for who may correct, what a
// change from one state to another has to do to the linked records, and the lead status that follows.
import type { AppointmentStatus, Outcome } from './appointments.ts';
import { APPOINTMENT_STATUSES, OUTCOMES } from './appointments.ts';
import { hasRole } from './roles.ts';

/** The closer of a call may correct it for this long after it was first recorded. The app's own rule. */
export const CORRECTION_WINDOW_HOURS = 24;

export type CallState = { status: AppointmentStatus; outcome: Outcome | null };

export const isCallStatus = (value: unknown): value is AppointmentStatus =>
  typeof value === 'string' && (APPOINTMENT_STATUSES as readonly string[]).includes(value);
export const isOutcome = (value: unknown): value is Outcome => typeof value === 'string' && (OUTCOMES as readonly string[]).includes(value);

type Viewer = { id: number; roles: readonly string[] };
export type CorrectableCall = {
  closer_id: number | null;
  closer_manager_id?: number | null;
  status: string;
  scheduled_at: Date | string;
  held_at?: Date | string | null;
  outcome_at?: Date | string | null;
  status_at?: Date | string | null;
};

const time = (value: Date | string | null | undefined): number | null => (value == null ? null : new Date(value).getTime());

/** When the call's status was first recorded. Calls recorded before `status_at` existed fall back to the call itself. */
export function recordedAt(call: CorrectableCall): Date {
  return new Date(time(call.status_at) ?? time(call.held_at) ?? time(call.outcome_at) ?? (time(call.scheduled_at) as number));
}

export type CorrectionRight = { ok: true; role: 'closer' | 'leader' } | { ok: false; reason: string };

/**
 * Who may correct a recorded call: its closer within 24 hours of the first recording; the closer's
 * manager or top management at any time. A call still scheduled has nothing recorded to correct.
 */
export function canCorrectCall(user: Viewer | null | undefined, call: CorrectableCall | null | undefined, now: Date): CorrectionRight {
  if (!user || !call) return { ok: false, reason: 'You cannot correct this call.' };
  if (call.status === 'scheduled') return { ok: false, reason: 'Nothing has been recorded for this call yet.' };
  if (hasRole(user, 'exec')) return { ok: true, role: 'leader' };
  if (hasRole(user, 'manager') && call.closer_id !== null && call.closer_id !== user.id && call.closer_manager_id === user.id) return { ok: true, role: 'leader' };
  if (hasRole(user, 'closer', 'manager') && call.closer_id === user.id) {
    const hours = (now.getTime() - recordedAt(call).getTime()) / 3_600_000;
    if (hours <= CORRECTION_WINDOW_HOURS) return { ok: true, role: 'closer' };
    return { ok: false, reason: `The closer can correct a call for ${CORRECTION_WINDOW_HOURS} hours after recording it. After that, ask your manager or top management.` };
  }
  return { ok: false, reason: "Only the closer of this call, the closer's manager or top management can correct it." };
}

/** A manager or top management reverses an opt-out; nobody else. */
export const canReverseOptOut = (user: Viewer | null | undefined): boolean => hasRole(user, 'manager', 'exec');

/** An outcome belongs to a held call only. Returns the problem, or null when the state is a possible one. */
export function stateProblem(state: CallState): string | null {
  if (state.outcome !== null && state.status !== 'held') return 'Only a held call has an outcome.';
  return null;
}

export type CorrectionPlan = {
  changed: boolean;
  /** Away from closed: the sale linked to this call is removed. */
  removeSale: boolean;
  /** To closed: a sale is created for this call. */
  createSale: boolean;
  /** Away from next meeting: the follow-up this call created is cancelled if it is still scheduled. */
  cancelFollowUp: boolean;
  /** To next meeting: the follow-up is booked in the same step. */
  bookFollowUp: boolean;
  /** To opted out: the shared opt-out is applied. */
  applyOptOut: boolean;
  /** Away from opted out: the opt-out is reversed. A manager or top management only. */
  reverseOptOut: boolean;
};

/** What changing a call from one recorded state to another has to do to the records linked to it. */
export function planCorrection(before: CallState, after: CallState): CorrectionPlan {
  const was = (outcome: Outcome) => before.outcome === outcome;
  const is = (outcome: Outcome) => after.outcome === outcome;
  return {
    changed: before.status !== after.status || before.outcome !== after.outcome,
    removeSale: was('closed') && !is('closed'),
    createSale: is('closed') && !was('closed'),
    cancelFollowUp: was('next_meeting') && !is('next_meeting'),
    bookFollowUp: is('next_meeting') && !was('next_meeting'),
    applyOptOut: is('opted_out') && !was('opted_out'),
    reverseOptOut: was('opted_out') && !is('opted_out'),
  };
}

export type LeadCall = { status: string; outcome: string | null; at: Date | string };

/**
 * The status a lead should have, worked out from its records after a correction:
 * opted out; else won when it has a sale; else set while a call is in the calendar or the latest
 * call that took place was held and still has no outcome; else pipeline (a held call tagged pipeline,
 * a missed call, a next meeting that is no longer booked, nothing but cancelled calls). A cancelled
 * call is passed over when looking for the latest. A lead with no call at all is working.
 */
export function deriveLeadStatus(input: { optedOut: boolean; hasSale: boolean; calls: readonly LeadCall[] }): 'opted_out' | 'won' | 'set' | 'pipeline' | 'working' {
  if (input.optedOut) return 'opted_out';
  if (input.hasSale) return 'won';
  if (input.calls.length === 0) return 'working';
  if (input.calls.some((call) => call.status === 'scheduled')) return 'set';
  // A cancelled call never happened, so it does not decide: the latest call that did (held or missed) does.
  const happened = input.calls.filter((call) => call.status !== 'cancelled').sort((a, b) => (time(b.at) as number) - (time(a.at) as number));
  const latest = happened[0];
  return latest && latest.status === 'held' && latest.outcome === null ? 'set' : 'pipeline';
}

/**
 * The status a lead returns to when its opt-out is reversed: the status stored at opt-out time.
 * Appointments the opt-out cancelled stay cancelled, so a lead that was set comes back as pipeline
 * unless a call is in the calendar. A lead opted out before the status was stored comes back as
 * working when it never had an appointment, otherwise as pipeline.
 */
export function statusAfterOptOutReversal(previous: string | null | undefined, has: { scheduled: boolean; anyAppointment: boolean }): string {
  if (previous === 'set') return has.scheduled ? 'set' : 'pipeline';
  if (previous && ['new', 'working', 'pipeline', 'lost', 'unqualified', 'won'].includes(previous)) return previous;
  return has.anyAppointment ? 'pipeline' : 'working';
}
