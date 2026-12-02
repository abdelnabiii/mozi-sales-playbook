// The pay calculators of playbook chapter 08: closer, setter and tiers. Pure, so the page can work
// the figures out as they are typed and the server can work them out again before saving.
// Top management only: nothing here may be imported by a page a manager or a rep can open.
// The cell names in the comments (B11, E14, F7 ...) are the playbook's spreadsheet cells.

const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
const div = (top: number | null, bottom: number | null): number | null => (finite(top) && finite(bottom) && bottom !== 0 ? top / bottom : null);
const mul = (...values: (number | null)[]): number | null => (values.every(finite) ? (values as number[]).reduce((a, b) => a * b, 1) : null);

/** A plain number as typed: '100,000' and ' 9 ' are fine; anything else, or below zero, is null. */
export function parseAmount(text: string | number | null | undefined): number | null {
  if (typeof text === 'number') return Number.isFinite(text) && text >= 0 ? text : null;
  const cleaned = (text ?? '').replace(/[,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/**
 * A share or a rate as typed, as a fraction: '6/9' (the playbook's "6 of 9"), '6 of 9', '50%' or
 * '50' all work; a bare number is read as a percentage. Null when it cannot be read or is above 100%.
 */
export function parseRate(text: string | null | undefined): number | null {
  const value = (text ?? '').trim();
  const pair = /^(\d+(?:\.\d+)?)\s*(?:\/|of)\s*(\d+(?:\.\d+)?)$/i.exec(value);
  let out: number | null = null;
  if (pair) out = Number(pair[2]) > 0 ? Number(pair[1]) / Number(pair[2]) : null;
  else {
    const amount = parseAmount(value.replace(/%$/, '').trim());
    out = amount === null ? null : amount / 100;
  }
  return out !== null && out >= 0 && out <= 1 ? out : null;
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-9);

// ---------- closer ----------

export type CloserInputs = {
  /** B2 */ onTargetEarnings: number | null;
  /** B3, a fraction */ fixedShare: number | null;
  /** B4 */ workingWeeks: number | null;
  /** B5 */ bookedCallsPerDay: number | null;
  /** B6, a fraction */ showRate: number | null;
  /** B7, a fraction */ closeRate: number | null;
  /** B8 */ workingDaysPerWeek: number | null;
};

export type CloserResults = {
  /** B11 */ fixedPay: number | null;
  /** B12 */ variablePerYear: number | null;
  /** B13 */ variablePerWeek: number | null;
  /** B14 */ attendedPerDay: number | null;
  /** B15 */ closesPerDay: number | null;
  /** B16 */ closesPerWeek: number | null;
  /** B17 */ ratePerSale: number | null;
  /** B18 */ closesPerYear: number | null;
  /** B19 */ annualVariableCheck: number | null;
  /** B20: fixed pay plus the variable check equals on-target earnings. Null until every input is given. */
  annualCheck: boolean | null;
};

export function closerPay(i: CloserInputs): CloserResults {
  const fixedPay = mul(i.onTargetEarnings, i.fixedShare);
  const variablePerYear = finite(i.fixedShare) ? mul(i.onTargetEarnings, 1 - i.fixedShare) : null;
  const variablePerWeek = div(variablePerYear, i.workingWeeks);
  const attendedPerDay = mul(i.bookedCallsPerDay, i.showRate);
  const closesPerDay = mul(attendedPerDay, i.closeRate);
  const closesPerWeek = mul(closesPerDay, i.workingDaysPerWeek);
  const ratePerSale = div(variablePerWeek, closesPerWeek);
  const closesPerYear = mul(closesPerWeek, i.workingWeeks);
  const annualVariableCheck = mul(ratePerSale, closesPerYear);
  const annualCheck = finite(fixedPay) && finite(annualVariableCheck) && finite(i.onTargetEarnings) ? near(fixedPay + annualVariableCheck, i.onTargetEarnings) : null;
  return { fixedPay, variablePerYear, variablePerWeek, attendedPerDay, closesPerDay, closesPerWeek, ratePerSale, closesPerYear, annualVariableCheck, annualCheck };
}

// ---------- setter ----------

export type SetterInputs = {
  /** E2 */ onTargetEarnings: number | null;
  /** E3, a fraction */ fixedShare: number | null;
  /** E4 */ appointmentsPerMonth: number | null;
  /** E5, a fraction */ showRate: number | null;
  /** E6, a fraction */ closeRate: number | null;
};

export type SetterResults = {
  /** E9 */ fixedPay: number | null;
  /** E10 */ variablePerYear: number | null;
  /** E11 */ variablePerMonth: number | null;
  /** E12 */ attendedPerMonth: number | null;
  /** E13 */ closesPerMonth: number | null;
  /** E14 */ ratePerSale: number | null;
  /** E15 */ appointmentsPerClose: number | null;
  /** E16 */ annualVariableCheck: number | null;
  /** E17 */ annualCheck: boolean | null;
};

export function setterPay(i: SetterInputs): SetterResults {
  const fixedPay = mul(i.onTargetEarnings, i.fixedShare);
  const variablePerYear = finite(i.fixedShare) ? mul(i.onTargetEarnings, 1 - i.fixedShare) : null;
  const variablePerMonth = div(variablePerYear, 12);
  const attendedPerMonth = mul(i.appointmentsPerMonth, i.showRate);
  const closesPerMonth = mul(attendedPerMonth, i.closeRate);
  const ratePerSale = div(variablePerMonth, closesPerMonth);
  const appointmentsPerClose = div(i.appointmentsPerMonth, closesPerMonth);
  const annualVariableCheck = mul(ratePerSale, closesPerMonth, 12);
  const annualCheck = finite(fixedPay) && finite(annualVariableCheck) && finite(i.onTargetEarnings) ? near(fixedPay + annualVariableCheck, i.onTargetEarnings) : null;
  return { fixedPay, variablePerYear, variablePerMonth, attendedPerMonth, closesPerMonth, ratePerSale, appointmentsPerClose, annualVariableCheck, annualCheck };
}

// ---------- tiers ----------

export type TierRow = { first: number | null; last: number | null; rate: number | null };
export type TierInputs = {
  tiers: TierRow[];
  /** H2 */ sales: number | null;
  /** H3 */ flatRate: number | null;
  /** H4, a fraction */ tolerance: number | null;
};
export type TierResults = {
  /** Columns E and F for each tier row. */
  rows: { sales: number; payout: number | null }[];
  /** F7 */ total: number | null;
  /** F8 */ blended: number | null;
  /** H5, a fraction */ difference: number | null;
  /** H6: null until a tolerance and a flat rate are given. */
  withinTolerance: boolean | null;
};

/** Column E: =MAX(0, MIN(sales, last) - first + 1). */
export function salesInTier(tier: TierRow, sales: number | null): number {
  if (!finite(sales) || !finite(tier.first) || !finite(tier.last)) return 0;
  return Math.max(0, Math.min(sales, tier.last) - tier.first + 1);
}

export function tierPay(i: TierInputs): TierResults {
  const rows = i.tiers.map((tier) => {
    const sales = salesInTier(tier, i.sales);
    return { sales, payout: sales === 0 ? 0 : mul(sales, tier.rate) };
  });
  const complete = finite(i.sales) && i.tiers.length > 0 && rows.every((row) => row.payout !== null);
  const total = complete ? rows.reduce((sum, row) => sum + (row.payout as number), 0) : null;
  const blended = div(total, i.sales);
  const difference = finite(blended) && finite(i.flatRate) && i.flatRate > 0 ? Math.abs(blended - i.flatRate) / i.flatRate : null;
  const withinTolerance = finite(difference) && finite(i.tolerance) ? difference <= i.tolerance : null;
  return { rows, total, blended, difference, withinTolerance };
}

/** What is wrong with a tier schedule, in words; empty when it can be used. */
export function tierProblems(tiers: readonly TierRow[]): string[] {
  const problems: string[] = [];
  tiers.forEach((tier, index) => {
    const n = index + 1;
    if (!finite(tier.first) || !finite(tier.last)) problems.push(`Tier ${n}: give the first and the last sale.`);
    else if (tier.last < tier.first) problems.push(`Tier ${n}: the last sale is before the first.`);
    const previous = tiers[index - 1];
    if (previous && finite(previous.last) && finite(tier.first) && tier.first !== previous.last + 1) problems.push(`Tier ${n}: should start at sale ${previous.last + 1}, straight after tier ${n - 1}.`);
  });
  return problems;
}

// ---------- formatting ----------

/** 83.333 -> '83.33'; 50000 -> '50,000'; null -> a dash. */
export function formatMoney(value: number | null | undefined): string {
  if (!finite(value)) return '–';
  const rounded = Math.round(value * 100) / 100;
  return rounded.toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2, maximumFractionDigits: 2 });
}

/** 0.02 -> '2%'; 0.6667 -> '66.7%'. */
export function formatShare(value: number | null | undefined): string {
  if (!finite(value)) return '–';
  const pct = Math.round(value * 1000) / 10;
  return `${pct.toLocaleString('en-GB', { maximumFractionDigits: 1 })}%`;
}

// ---------- the one-page plan ----------

/**
 * Fill the playbook's one-page layout. `values` gives, for each placeholder name, the values for
 * its occurrences in order ([AMOUNT] appears twice: on-target earnings, then fixed pay). An
 * occurrence with no value, or an empty one, stays as the bracketed placeholder.
 */
export function fillTemplate(template: string, values: Record<string, readonly (string | null | undefined)[]>): string {
  const seen = new Map<string, number>();
  return template.replace(/\[([^\]\n]+)\]/g, (whole, inner: string) => {
    // "[DEFINITION, for example first payment received]" is keyed by the word before the comma.
    const name = inner.split(',')[0].trim();
    const list = values[name];
    if (!list) return whole;
    const index = seen.get(name) ?? 0;
    seen.set(name, index + 1);
    const value = list[index];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : whole;
  });
}

// ---------- a saved plan ----------

export type PlanText = {
  role: string;
  effectiveFrom: string;
  fixedFrequency: string;
  variableFrequency: string;
  closedSaleMeans: string;
  period: string;
  selfGeneratedRate: string;
  cancellations: string;
  nextReview: string;
  managerName: string;
};
export const PLAN_TEXT_KEYS = ['role', 'effectiveFrom', 'fixedFrequency', 'variableFrequency', 'closedSaleMeans', 'period', 'selfGeneratedRate', 'cancellations', 'nextReview', 'managerName'] as const satisfies readonly (keyof PlanText)[];

/** What the page posts and the table stores: every figure as typed. */
export type PlanInputs = {
  kind: 'closer' | 'setter';
  closer: Record<keyof CloserInputs, string>;
  setter: Record<keyof SetterInputs, string>;
  tiers: { first: string; last: string; rate: string }[];
  tierSales: string;
  tierFlatRate: string;
  tierTolerance: string;
  text: PlanText;
};

export const CLOSER_KEYS = ['onTargetEarnings', 'fixedShare', 'workingWeeks', 'bookedCallsPerDay', 'showRate', 'closeRate', 'workingDaysPerWeek'] as const satisfies readonly (keyof CloserInputs)[];
export const SETTER_KEYS = ['onTargetEarnings', 'fixedShare', 'appointmentsPerMonth', 'showRate', 'closeRate'] as const satisfies readonly (keyof SetterInputs)[];
const CLOSER_RATES: readonly string[] = ['fixedShare', 'showRate', 'closeRate'];

export function readCloser(raw: Record<string, string | undefined>): CloserInputs {
  return Object.fromEntries(CLOSER_KEYS.map((key) => [key, CLOSER_RATES.includes(key) ? parseRate(raw[key]) : parseAmount(raw[key])])) as CloserInputs;
}
export function readSetter(raw: Record<string, string | undefined>): SetterInputs {
  return Object.fromEntries(SETTER_KEYS.map((key) => [key, CLOSER_RATES.includes(key) ? parseRate(raw[key]) : parseAmount(raw[key])])) as SetterInputs;
}
export function readTiers(i: Pick<PlanInputs, 'tiers' | 'tierSales' | 'tierFlatRate' | 'tierTolerance'>): TierInputs {
  return {
    tiers: i.tiers.filter((t) => t.first.trim() !== '' || t.last.trim() !== '' || t.rate.trim() !== '').map((t) => ({ first: parseAmount(t.first), last: parseAmount(t.last), rate: parseAmount(t.rate) })),
    sales: parseAmount(i.tierSales),
    flatRate: parseAmount(i.tierFlatRate),
    tolerance: parseRate(i.tierTolerance),
  };
}

const blankOf = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((key) => [key, ''])) as Record<K, string>;

/** A plan with nothing filled in: no figure is a default. */
export function emptyPlan(): PlanInputs {
  return {
    kind: 'closer',
    closer: blankOf(CLOSER_KEYS),
    setter: blankOf(SETTER_KEYS),
    tiers: [{ first: '', last: '', rate: '' }, { first: '', last: '', rate: '' }, { first: '', last: '', rate: '' }],
    tierSales: '',
    tierFlatRate: '',
    tierTolerance: '',
    text: blankOf(PLAN_TEXT_KEYS),
  };
}

export type PlanResults = { closer: CloserResults; setter: SetterResults; tiers: TierResults };

export function planResults(inputs: PlanInputs): PlanResults {
  return { closer: closerPay(readCloser(inputs.closer)), setter: setterPay(readSetter(inputs.setter)), tiers: tierPay(readTiers(inputs)) };
}

/** The values for the playbook's one-page layout, from a saved plan. Anything not given stays a placeholder. */
export function planTemplateValues(inputs: PlanInputs, results: PlanResults, company: string, companyRole?: string): Record<string, string[]> {
  const closer = inputs.kind === 'closer';
  const figures = closer ? results.closer : results.setter;
  const money = (n: number | null) => (n === null ? '' : formatMoney(n));
  const ote = parseAmount(closer ? inputs.closer.onTargetEarnings : inputs.setter.onTargetEarnings);
  const volume = closer ? results.closer.closesPerWeek : results.setter.closesPerMonth;
  const tiers = readTiers(inputs).tiers;
  const t = inputs.text;
  return {
    ROLE: [t.role || companyRole || (closer ? 'Closer' : 'Setter')],
    COMPANY: [company],
    DATE: [t.effectiveFrom, t.nextReview],
    AMOUNT: [money(ote), money(figures.fixedPay)],
    FREQUENCY: [t.fixedFrequency, t.variableFrequency],
    RATE: [money(figures.ratePerSale), t.selfGeneratedRate],
    DEFINITION: [t.closedSaleMeans],
    TARGET: [money(volume)],
    PERIOD: [t.period || (closer ? 'week' : 'month')],
    N1: [tiers[0]?.last != null ? String(tiers[0].last) : ''],
    'N1+1': [tiers[1]?.first != null ? String(tiers[1].first) : ''],
    N2: [tiers[1]?.last != null ? String(tiers[1].last) : '', tiers[1]?.last != null ? String(tiers[1].last) : ''],
    'RATE 1': [money(tiers[0]?.rate ?? null)],
    'RATE 2': [money(tiers[1]?.rate ?? null)],
    'RATE 3': [money(tiers[2]?.rate ?? null)],
    RULE: [t.cancellations],
    'MANAGER NAME': [t.managerName],
  };
}
