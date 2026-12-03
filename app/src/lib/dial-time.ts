// Dial time. The promotion checklist asks for dial hours per day; the app cannot measure them,
// because the time between calls is not logged. The rep types the day's dial minutes on the
// end-of-day report; the app only suggests a starting figure from the calls they logged. Pure.

/** The suggestion for the day: the summed duration of the calls logged, in whole minutes. Always an underestimate. */
export function dialSuggestionMinutes(totalCallSeconds: number | null | undefined): number {
  const seconds = Number(totalCallSeconds ?? 0);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds / 60) : 0;
}

export type DialAverage = {
  /** Mean reported dial minutes per working day reported; null when no day has a figure. */
  minutes: number | null;
  /** Days with a dial-time figure on the report. */
  days: number;
};

/** The average over the days that reported a figure. A day with no figure is left out, not counted as zero. */
export function averageDialMinutes(reported: readonly (number | null | undefined)[]): DialAverage {
  const values = reported.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  if (values.length === 0) return { minutes: null, days: 0 };
  return { minutes: values.reduce((sum, value) => sum + value, 0) / values.length, days: values.length };
}

/** Hours with one decimal, as the promotion checklist's dial-time row takes them: 345 minutes is '5.8'. '' when there is no figure. */
export function dialHoursText(minutes: number | null): string {
  return minutes === null ? '' : String(Math.round((minutes / 60) * 10) / 10);
}

/** '5 h 45 min', '40 min', or a dash. */
export function formatDialTime(minutes: number | null): string {
  if (minutes === null) return '–';
  const whole = Math.round(minutes);
  const h = Math.floor(whole / 60);
  const m = whole % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}
