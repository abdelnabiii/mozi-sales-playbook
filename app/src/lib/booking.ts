// Booking rules (playbook chapter 03, "Booking rules"; ARCHITECTURE.md). Pure,
// so the booking form can show the same answer the server enforces.
import { dayDiff } from './time.ts';

export const TEST_VALUES = ['yes', 'no', 'unknown'] as const;
export type TestValue = (typeof TEST_VALUES)[number];
export const QUALIFICATION_TESTS = ['budget', 'authority', 'need', 'timing'] as const;
export type QualificationTest = (typeof QUALIFICATION_TESTS)[number];
export type QualificationTests = Record<QualificationTest, TestValue>;

export const TEST_LABELS: Record<QualificationTest, string> = {
  budget: 'Budget',
  authority: 'Authority',
  need: 'Need',
  timing: 'Timing',
};

export type BookingIssueCode =
  | 'invalid_time'
  | 'in_past'
  | 'beyond_tomorrow'
  | 'beyond_window'
  | 'window_overridden'
  | 'tests_unknown'
  | 'budget_no'
  | 'test_not_met'
  | 'decision_makers';

export type BookingIssue = { code: BookingIssueCode; message: string };

export type BookingCheck = {
  ok: boolean;
  /** Reasons the booking is refused. */
  errors: BookingIssue[];
  /** Shown to the rep; they do not stop the booking. */
  warnings: BookingIssue[];
  /** Calendar days from today in the team's zone: 0 today, 1 tomorrow. Null when the time is not valid. */
  daysOut: number | null;
  /** True when the time is beyond the window and a manager's override let it through. */
  overridden: boolean;
};

export function validateBooking(input: {
  scheduledAt: Date | null;
  now: Date;
  zone: string;
  /** Setting booking_max_days. */
  maxDays: number;
  /** The recorded tests; null when nothing has been recorded, which counts as all unknown. */
  qualification: QualificationTests | null;
  decisionMakersConfirmed: boolean;
  /** The person booking is a manager or top management. */
  canOverride?: boolean;
  /** They ticked the override box. */
  override?: boolean;
}): BookingCheck {
  const { scheduledAt, now, zone, maxDays, qualification, decisionMakersConfirmed } = input;
  const errors: BookingIssue[] = [];
  const warnings: BookingIssue[] = [];
  let daysOut: number | null = null;
  let overridden = false;

  // ----- the time -----
  if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
    errors.push({ code: 'invalid_time', message: 'Choose a date and time.' });
  } else if (scheduledAt.getTime() <= now.getTime()) {
    daysOut = dayDiff(now, scheduledAt, zone);
    errors.push({ code: 'in_past', message: 'Choose a time in the future.' });
  } else {
    daysOut = dayDiff(now, scheduledAt, zone);
    if (daysOut > maxDays) {
      if (input.canOverride && input.override) {
        overridden = true;
        warnings.push({
          code: 'window_overridden',
          message: `This is ${daysOut} days out, beyond the ${maxDays}-day limit. Booked on your override.`,
        });
      } else {
        errors.push({
          code: 'beyond_window',
          message: input.canOverride
            ? `This is ${daysOut} days out. Appointments are not booked more than ${maxDays} days out; tick the override to allow it.`
            : `This is ${daysOut} days out. Appointments are not booked more than ${maxDays} days out. Offer an earlier time, or agree a day to call back and keep the lead in your follow-up. A manager can override.`,
        });
      }
    } else if (daysOut > 1) {
      warnings.push({
        code: 'beyond_tomorrow',
        message: `This is ${daysOut} days out. The default is today or tomorrow; a later date needs a reason from the buyer.`,
      });
    }
  }

  // ----- qualification -----
  const tests: QualificationTests = qualification ?? { budget: 'unknown', authority: 'unknown', need: 'unknown', timing: 'unknown' };
  const unknown = QUALIFICATION_TESTS.filter((t) => tests[t] === 'unknown');
  if (unknown.length > 0) {
    errors.push({
      code: 'tests_unknown',
      message: `Record all four qualification tests before booking. Not yet recorded: ${unknown.map((t) => TEST_LABELS[t].toLowerCase()).join(', ')}.`,
    });
  }
  if (tests.budget === 'no') {
    errors.push({ code: 'budget_no', message: 'Budget is recorded as no. Do not book anyone who cannot fund the purchase.' });
  }
  for (const t of ['authority', 'need', 'timing'] as const) {
    if (tests[t] === 'no') {
      warnings.push({ code: 'test_not_met', message: `${TEST_LABELS[t]} is recorded as not met. See "When a test is not met" before booking.` });
    }
  }

  // ----- attendance -----
  if (!decisionMakersConfirmed) {
    errors.push({ code: 'decision_makers', message: 'Confirm that every decision maker will attend.' });
  }

  return { ok: errors.length === 0, errors, warnings, daysOut, overridden };
}
