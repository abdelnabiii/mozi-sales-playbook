// Ramp gates (playbook chapter 09): evaluate a rep's weekly figures against the threshold
// settings. Pure. The thresholds default to the source team's figures (migration 005) and
// are edited at /company/targets; an empty threshold is "not set" and can never be met.
import { parseBool, parseOptionalCount } from './settings.ts';
import { dayDiff } from './time.ts';

export type RampTrack = 'setter' | 'closer';

/** Gate keys in order. The rows of the chapter 09 tables line up with these, one to one. */
export const GATES = {
  setter: ['gate1', 'gate2', 'fully_ramped'],
  closer: ['self_sets', 'outbound_low', 'outbound_mid_high', 'inbound'],
} as const;
export type SetterGate = (typeof GATES.setter)[number];
export type CloserGate = (typeof GATES.closer)[number];
export type GateKey = SetterGate | CloserGate;

export const isGate = (track: RampTrack, gate: string): gate is GateKey => (GATES[track] as readonly string[]).includes(gate);

/** Every threshold setting with its default (the same values migration 005 inserts) and whether that default is the source team's figure. */
export const RAMP_SETTINGS = {
  'ramp.setter_gate1_connect_cap': { label: 'Setter gate 1: connect cap per day', unit: 'connects', value: '30', sourceFigure: true },
  'ramp.setter_gate1_min_conversations': { label: 'Setter gate 1: conversations from the capped connects', unit: 'conversations', value: '10', sourceFigure: true },
  'ramp.setter_gate1_min_sets_week': { label: 'Setter gate 1: sets in the week', unit: 'sets', value: '10', sourceFigure: true },
  'ramp.setter_gate2_set_cap': { label: 'Setter gate 2: set cap per day', unit: 'sets', value: '3', sourceFigure: true },
  'ramp.setter_gate2_min_show_rate': { label: 'Setter gate 2: show rate to clear', unit: '%', value: '60', sourceFigure: true },
  'ramp.setter_full_min_sets_week': { label: 'Fully ramped: sets a week, more than', unit: 'sets', value: '12', sourceFigure: true },
  'ramp.setter_full_min_show_rate': { label: 'Fully ramped: show rate, above', unit: '%', value: '70', sourceFigure: true },
  'ramp.setter_full_min_closes_week': { label: 'Fully ramped: closes a week from own sets, more than', unit: 'closes', value: '3', sourceFigure: true },
  'ramp.setter_full_deadline_days': { label: 'Fully ramped: deadline from the start date', unit: 'days', value: '60', sourceFigure: true },
  'ramp.closer_gate1_self_set_cap': { label: 'Closer gate 1: self-set cap per day', unit: 'sets', value: '1', sourceFigure: true },
  'ramp.closer_gate1_min_self_closes_week': { label: 'Closer gate 1: self-set closes a week', unit: 'closes', value: '2', sourceFigure: true },
  'ramp.closer_gate1_weeks': { label: 'Closer gate 1: consecutive weeks', unit: 'weeks', value: '3', sourceFigure: true },
  'ramp.closer_min_show_rate': { label: 'Closer outbound rotation: show rate', unit: '%', value: '60', sourceFigure: true },
  'ramp.closer_min_offer_rate': { label: 'Closer outbound rotation: offer rate', unit: '%', value: '90', sourceFigure: true },
  'ramp.closer_min_close_rate': { label: 'Closer outbound rotation: close rate, above', unit: '%', value: '30', sourceFigure: true },
  'ramp.min_shows_for_rate': { label: 'Appointments that must fall due before a rate counts', unit: 'appointments', value: '', sourceFigure: false },
} as const;
export type RampSettingKey = keyof typeof RAMP_SETTINGS;
export const RAMP_SETTING_KEYS = Object.keys(RAMP_SETTINGS) as RampSettingKey[];

export type RampThresholds = Record<RampSettingKey, number | null>;

/** Read the thresholds from raw settings. Empty or malformed text is null: not set. */
export function parseRampThresholds(raw: Record<string, string | undefined>): RampThresholds {
  return Object.fromEntries(RAMP_SETTING_KEYS.map((key) => [key, parseOptionalCount(raw[key])])) as RampThresholds;
}

/** One week of a rep's figures. Pass completed weeks, oldest first. */
export type RampWeek = {
  connects: number;
  conversations: number;
  sets: number;
  shows: number;
  no_shows: number;
  /** Sales from the rep's own sets (setter track). */
  set_closes: number;
  /** Closer track. */
  held: number;
  offers: number;
  closes: number;
  self_closes: number;
};

export type GateStatus = 'met' | 'not_met' | 'not_enough_data';
export type GateCheck = { label: string; value: string; threshold: string; met: boolean | null };
export type GateResult = {
  track: RampTrack;
  gate: GateKey;
  status: GateStatus;
  checks: GateCheck[];
  /** What is still needed, in plain words. Empty when met. */
  missing: string[];
  /** The cap that goes with this gate. It is enforced only while the rep has an active ramp record at the gate (see capLines). */
  cap: string | null;
  /** True when the source gives no numeric test and the manager decides. */
  manual: boolean;
};

const pct = (value: number) => `${Math.round(value * 100)}%`;
const rate = (top: number, bottom: number) => (bottom > 0 ? top / bottom : null);

type Test = { label: string; value: number | null; threshold: number | null; strict?: boolean; percent?: boolean; noData?: string };

/** Turn a list of tests into a result: any missing threshold or value is "not enough data"; otherwise all must pass. */
function judge(track: RampTrack, gate: GateKey, tests: Test[], cap: string | null): GateResult {
  const missing: string[] = [];
  let unknown = false;
  const checks = tests.map((test): GateCheck => {
    const show = (n: number) => (test.percent ? pct(n) : String(Math.round(n * 10) / 10));
    const sign = test.strict ? 'more than ' : 'at least ';
    if (test.threshold === null) {
      unknown = true;
      missing.push(`${test.label}: no threshold is set.`);
      return { label: test.label, value: test.value === null ? 'no data' : show(test.value), threshold: 'not set', met: null };
    }
    const threshold = test.percent ? test.threshold / 100 : test.threshold;
    if (test.value === null) {
      unknown = true;
      missing.push(test.noData ?? `${test.label}: no data yet.`);
      return { label: test.label, value: 'no data', threshold: sign + show(threshold), met: null };
    }
    const met = test.strict ? test.value > threshold : test.value >= threshold;
    if (!met) missing.push(`${test.label}: ${show(test.value)}, needs ${sign}${show(threshold)}.`);
    return { label: test.label, value: show(test.value), threshold: sign + show(threshold), met };
  });
  const failed = checks.some((check) => check.met === false);
  return { track, gate, status: failed ? 'not_met' : unknown ? 'not_enough_data' : 'met', checks, missing, cap, manual: false };
}

/** A show rate counts only when enough appointments fell due (the optional minimum; otherwise one or more). */
function showRate(week: RampWeek | undefined, t: RampThresholds): number | null {
  if (!week) return null;
  const due = week.shows + week.no_shows;
  if (due === 0 || due < (t['ramp.min_shows_for_rate'] ?? 1)) return null;
  return week.shows / due;
}

/**
 * Setter gate 1, gate 2 and fully ramped, judged on the latest completed week.
 * Gate 1 reads the source's "30 connects into 10 conversations" as a ratio, so a week under the
 * cap is judged fairly, and asks for the week's sets as well.
 */
export function evaluateSetterRamp(weeks: readonly RampWeek[], t: RampThresholds): GateResult[] {
  const week = weeks[weeks.length - 1];
  const capConnects = t['ramp.setter_gate1_connect_cap'];
  const minConversations = t['ramp.setter_gate1_min_conversations'];
  const conversationShare = capConnects && minConversations !== null ? (minConversations / capConnects) * 100 : null;
  const shows = showRate(week, t);
  const noShows = 'Show rate: not enough appointments have fallen due yet.';
  return [
    judge('setter', 'gate1', [
      { label: 'Connects that became conversations', value: week ? rate(week.conversations, week.connects) : null, threshold: conversationShare, percent: true, noData: 'No connects logged in the last completed week.' },
      { label: 'Sets in the week', value: week ? week.sets : null, threshold: t['ramp.setter_gate1_min_sets_week'] },
    ], capConnects === null ? null : `${capConnects} connects a day`),
    judge('setter', 'gate2', [
      { label: 'Show rate', value: shows, threshold: t['ramp.setter_gate2_min_show_rate'], percent: true, noData: noShows },
    ], t['ramp.setter_gate2_set_cap'] === null ? null : `${t['ramp.setter_gate2_set_cap']} sets a day`),
    judge('setter', 'fully_ramped', [
      { label: 'Sets in the week', value: week ? week.sets : null, threshold: t['ramp.setter_full_min_sets_week'], strict: true },
      { label: 'Show rate', value: shows, threshold: t['ramp.setter_full_min_show_rate'], percent: true, strict: true, noData: noShows },
      { label: 'Closes in the week from own sets', value: week ? week.set_closes : null, threshold: t['ramp.setter_full_min_closes_week'], strict: true },
    ], null),
  ];
}

/**
 * The closer stages: self-sets for consecutive weeks, then the outbound rotation thresholds
 * (the same figures at each tier), then the inbound rotation, which the manager decides.
 */
export function evaluateCloserRamp(weeks: readonly RampWeek[], t: RampThresholds): GateResult[] {
  const week = weeks[weeks.length - 1];
  const needWeeks = t['ramp.closer_gate1_weeks'];
  const minSelf = t['ramp.closer_gate1_min_self_closes_week'];
  let run = 0;
  if (minSelf !== null) {
    for (let i = weeks.length - 1; i >= 0 && weeks[i].self_closes >= minSelf; i -= 1) run += 1;
  }
  const enoughHistory = needWeeks !== null && weeks.length >= needWeeks;
  const gate1 = judge('closer', 'self_sets', [
    { label: 'Self-set closes in the latest week', value: week ? week.self_closes : null, threshold: minSelf },
    {
      label: 'Consecutive weeks at that rate',
      value: minSelf === null || (!enoughHistory && run === weeks.length) ? null : run,
      threshold: needWeeks,
      noData: 'Not enough completed weeks on record yet.',
    },
  ], t['ramp.closer_gate1_self_set_cap'] === null ? null : `${t['ramp.closer_gate1_self_set_cap']} self-set a day`);

  const outbound = (gate: CloserGate, cap: string) =>
    judge('closer', gate, [
      { label: 'Show rate', value: showRate(week, t), threshold: t['ramp.closer_min_show_rate'], percent: true, noData: 'Show rate: not enough appointments have fallen due yet.' },
      { label: 'Offer rate', value: week ? rate(week.offers, week.held) : null, threshold: t['ramp.closer_min_offer_rate'], percent: true, noData: 'Offer rate: no calls held in the last completed week.' },
      { label: 'Close rate', value: week ? rate(week.closes, week.shows) : null, threshold: t['ramp.closer_min_close_rate'], percent: true, strict: true, noData: 'Close rate: no calls held in the last completed week.' },
    ], cap);

  return [
    gate1,
    outbound('outbound_low', 'Leads from the lowest tier only'),
    outbound('outbound_mid_high', 'Leads from the tier reached'),
    {
      track: 'closer',
      gate: 'inbound',
      status: 'not_enough_data',
      checks: [],
      missing: ['The source gives no figure for this stage: the manager decides when a seat is open.'],
      cap: 'Entry controlled by the manager',
      manual: true,
    },
  ];
}

/** The first gate in order that is not cleared, or null when every gate is cleared. */
export function currentGate(track: RampTrack, cleared: readonly string[]): GateKey | null {
  return GATES[track].find((gate) => !cleared.includes(gate)) ?? null;
}

/** Is the rep behind their current gate? Only a clear "not met" counts; missing data does not. */
export function isBehind(results: readonly GateResult[], cleared: readonly string[]): boolean {
  if (results.length === 0) return false;
  const gate = currentGate(results[0].track, cleared);
  return results.find((result) => result.gate === gate)?.status === 'not_met';
}

// ---------- caps while in ramp ----------

/** A row of `ramp_status`: `in_progress` is an active ramp record at that gate; `cleared` is a gate passed. */
export type RampRecord = { track: string; gate: string; status: string };

export const CAP_KINDS = ['connects', 'sets', 'self_sets'] as const;
export type CapKind = (typeof CAP_KINDS)[number];

/** The three caps the playbook puts on a rep in ramp, each with the gate it belongs to and the setting that holds its figure. */
export const CAPS: Record<CapKind, { track: RampTrack; gate: GateKey; setting: RampSettingKey; what: string; gateName: string; blocks: string }> = {
  connects: { track: 'setter', gate: 'gate1', setting: 'ramp.setter_gate1_connect_cap', what: 'connects', gateName: 'setter gate 1', blocks: 'No further connect can be logged today.' },
  sets: { track: 'setter', gate: 'gate2', setting: 'ramp.setter_gate2_set_cap', what: 'sets', gateName: 'setter gate 2', blocks: 'No further appointment can be booked today.' },
  self_sets: { track: 'closer', gate: 'self_sets', setting: 'ramp.closer_gate1_self_set_cap', what: 'self-set appointments', gateName: 'closer gate 1', blocks: 'No further self-set appointment can be booked today.' },
};

/** Setting `ramp.enforce_caps`: on unless it is switched off. */
export const rampCapsEnforced = (raw: Record<string, string | undefined>): boolean => parseBool(raw['ramp.enforce_caps'], true);

/** Does the person have an active ramp record at this gate: a row that is in progress, not cleared? */
export const hasActiveRecord = (records: readonly RampRecord[], track: RampTrack, gate: string): boolean =>
  records.some((record) => record.track === track && record.gate === gate && record.status === 'in_progress');

export type CapLine = {
  kind: CapKind;
  cap: number;
  /** Today's count against the cap. */
  count: number;
  reached: boolean;
  /** Reached, enforcement on, and no manager override for today. */
  blocked: boolean;
  /** Reached, but a manager or top management has lifted the cap for today. */
  overridden: boolean;
  message: string;
};

/**
 * The caps that apply to one person today. A cap applies only while the person has an active
 * ramp record at its gate and the cap has a figure; someone with no ramp record is never capped.
 * A cap that is reached blocks unless enforcement is switched off or a manager has lifted it for the day.
 */
export function capLines(input: {
  records: readonly RampRecord[];
  thresholds: RampThresholds;
  counts: Record<CapKind, number>;
  enforce: boolean;
  overridden: boolean;
}): CapLine[] {
  const lines: CapLine[] = [];
  for (const kind of CAP_KINDS) {
    const def = CAPS[kind];
    const cap = input.thresholds[def.setting];
    if (cap === null || !hasActiveRecord(input.records, def.track, def.gate)) continue;
    const count = input.counts[kind];
    const reached = count >= cap;
    const blocked = reached && input.enforce && !input.overridden;
    const lifted = reached && input.enforce && input.overridden;
    const base = `Ramp cap, ${def.gateName}: ${count} of ${cap} ${def.what} today.`;
    const message = !reached
      ? base
      : blocked
        ? `${base} The cap is reached. ${def.blocks} A manager or top management can lift the cap for today.`
        : lifted
          ? `${base} The cap is reached, and has been lifted for today by a manager.`
          : `${base} The cap is reached. Enforcement is switched off, so nothing is blocked.`;
    lines.push({ kind, cap, count, reached, blocked, overridden: lifted, message });
  }
  return lines;
}

/** The line that blocks this kind of action today, or null. */
export const blockingCap = (lines: readonly CapLine[], kind: CapKind): CapLine | null => lines.find((line) => line.kind === kind && line.blocked) ?? null;

// ---------- the fully ramped deadline ----------

export type DeadlineStatus = {
  /** Calendar days since the rep started, in the team's zone. */
  days: number;
  /** Setting `ramp.setter_full_deadline_days`; null when it is not set. */
  deadline: number | null;
  /** Past the deadline and not fully ramped. */
  overdue: boolean;
};

/** Days since the start against the deadline for being fully ramped. Never overdue without a deadline or once fully ramped. */
export function deadlineStatus(input: { startedAt: Date | string; now: Date; zone: string; deadlineDays: number | null; fullyRamped: boolean }): DeadlineStatus {
  const days = Math.max(0, dayDiff(input.startedAt, input.now, input.zone));
  return { days, deadline: input.deadlineDays, overdue: input.deadlineDays !== null && !input.fullyRamped && days > input.deadlineDays };
}

/** The gate after this one on its track, or null at the end. */
export function nextGate(track: RampTrack, gate: string): GateKey | null {
  const gates = GATES[track] as readonly GateKey[];
  const index = gates.indexOf(gate as GateKey);
  return index === -1 || index === gates.length - 1 ? null : gates[index + 1];
}
