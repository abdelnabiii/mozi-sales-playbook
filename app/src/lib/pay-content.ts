// Tables and layouts read out of playbook chapter 08 (pay and the career ladder).
// Pure: every function takes the chapter's Markdown. Chapter 08 is top management only, so call
// these only from a page or action that has already checked for that role (the one exception is
// ladderSteps' titles, which reach others only through the ladder_steps table once saved).
import { extractSection } from './content.ts';
import type { MdTable } from './content-tables.ts';
import { firstCodeBlock, leadingFigure, parseTables, sectionTable } from './content-tables.ts';
import type { CloserInputs, CloserResults, SetterInputs, SetterResults } from './pay.ts';

/** The spreadsheet cell each figure sits in, so labels and formulas are taken from the playbook's tables. */
export const CLOSER_INPUT_CELLS: Record<string, keyof CloserInputs> = {
  B2: 'onTargetEarnings', B3: 'fixedShare', B4: 'workingWeeks', B5: 'bookedCallsPerDay', B6: 'showRate', B7: 'closeRate', B8: 'workingDaysPerWeek',
};
export const CLOSER_RESULT_CELLS: Record<string, keyof CloserResults> = {
  B11: 'fixedPay', B12: 'variablePerYear', B13: 'variablePerWeek', B14: 'attendedPerDay', B15: 'closesPerDay', B16: 'closesPerWeek',
  B17: 'ratePerSale', B18: 'closesPerYear', B19: 'annualVariableCheck', B20: 'annualCheck',
};
export const SETTER_INPUT_CELLS: Record<string, keyof SetterInputs> = {
  E2: 'onTargetEarnings', E3: 'fixedShare', E4: 'appointmentsPerMonth', E5: 'showRate', E6: 'closeRate',
};
export const SETTER_RESULT_CELLS: Record<string, keyof SetterResults> = {
  E9: 'fixedPay', E10: 'variablePerYear', E11: 'variablePerMonth', E12: 'attendedPerMonth', E13: 'closesPerMonth', E14: 'ratePerSale',
  E15: 'appointmentsPerClose', E16: 'annualVariableCheck', E17: 'annualCheck',
};

export type CalcRow = { cell: string; field: string; label: string; formula: string; illustration: string | null };

const strip = (text: string | undefined) => (text ?? '').replace(/`/g, '').trim();

/** An illustrative input as it would be typed: '100,000' -> '100000', '6 of 9 (enter `=6/9`)' -> '6/9', '50%' -> '50%'. */
export function illustrationInput(cell: string | undefined): string | null {
  const pair = /^\s*(\d+)\s+of\s+(\d+)/.exec(cell ?? '');
  return pair ? `${pair[1]}/${pair[2]}` : leadingFigure(cell);
}

function rowsOf(table: MdTable | null, cells: Record<string, string>, formulaAt: number | null, illustrationAt: number | null): CalcRow[] {
  return (table?.rows ?? []).flatMap((row) => {
    const field = cells[row[0]];
    return field ? [{ cell: row[0], field, label: strip(row[1]), formula: formulaAt === null ? '' : strip(row[formulaAt]), illustration: illustrationAt === null ? null : illustrationInput(row[illustrationAt]) }] : [];
  });
}

export type PayCalculatorContent = {
  closerInputs: CalcRow[];
  closerResults: CalcRow[];
  setterInputs: CalcRow[];
  setterResults: CalcRow[];
  tierHead: string[];
  /** The source's illustrative tiers: only rows whose rate is a figure. */
  tierIllustration: { first: string; last: string; rate: string }[];
  /** Labels for total, blend, flat rate, tolerance, difference and check, keyed by cell. */
  tierCells: Record<string, { label: string; formula: string }>;
  tierIllustrationSales: string | null;
  tierIllustrationFlatRate: string | null;
};

/** Everything the pay page needs from chapter 08's calculator tables. */
export function payCalculatorContent(chapter08: string): PayCalculatorContent {
  const calculator = extractSection(chapter08, 'Calculator') ?? '';
  const [tierTable, checkTable] = parseTables(calculator);
  const tierCells: PayCalculatorContent['tierCells'] = {};
  for (const row of checkTable?.rows ?? []) tierCells[row[0]] = { label: strip(row[1]), formula: strip(row[2]) };
  const flat = (checkTable?.rows ?? []).find((row) => row[0] === 'H3');
  const salesMatch = /at (\d+) sales/.exec(checkTable?.head[3] ?? '');
  return {
    closerInputs: rowsOf(sectionTable(chapter08, 'Closer: inputs'), CLOSER_INPUT_CELLS, null, 2),
    closerResults: rowsOf(sectionTable(chapter08, 'Closer: formulas'), CLOSER_RESULT_CELLS, 2, null),
    setterInputs: rowsOf(sectionTable(chapter08, 'Setter: inputs'), SETTER_INPUT_CELLS, null, null),
    setterResults: rowsOf(sectionTable(chapter08, 'Setter: formulas'), SETTER_RESULT_CELLS, 2, null),
    tierHead: (tierTable?.head ?? []).map((cell) => cell.replace(/^[A-F]:\s*/, '').replace(/\s*\(source's illustration\)/, '')),
    tierIllustration: (tierTable?.rows ?? []).flatMap((row) => {
      const [first, last, rate] = [leadingFigure(row[2]), leadingFigure(row[3]), /^\d[\d,.]*$/.test((row[4] ?? '').trim()) ? leadingFigure(row[4]) : null];
      return first && last && rate ? [{ first, last, rate }] : [];
    }),
    tierCells,
    tierIllustrationSales: salesMatch ? salesMatch[1] : null,
    tierIllustrationFlatRate: leadingFigure(flat?.[3]),
  };
}

/** The one-page pay plan layout (chapter 08, "Pay plan on one page"). */
export const payPlanTemplate = (chapter08: string): string => firstCodeBlock(extractSection(chapter08, 'Pay plan on one page')) ?? '';

export type LadderRow = { step: string; title: string; howReached: string; perk: string; payChange: string };

/** The playbook's ladder (chapter 08, "The ladder"): six titles, with thresholds left as [TARGET]. */
export function ladderRows(chapter08: string): LadderRow[] {
  return (sectionTable(chapter08, 'The ladder')?.rows ?? []).map(([step, title, howReached, perk, payChange]) => ({
    step, title: title ?? '', howReached: howReached ?? '', perk: perk ?? '', payChange: payChange ?? '',
  }));
}

/** The yes/no checks under the ladder design worksheet (chapter 08). */
export function ladderChecks(chapter08: string): string[] {
  const tables = parseTables(extractSection(chapter08, 'Ladder design worksheet') ?? '');
  const checks = tables.find((table) => table.head[0]?.toLowerCase() === 'check');
  return (checks?.rows ?? []).map(([check]) => check);
}
