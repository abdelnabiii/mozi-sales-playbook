// The hiring budget of playbook chapter 07 ("Hiring budget"): the most that may be spent to acquire
// one hire. Pure. Top management only.

/** The playbook's 3 to 1 rule: each hire returns three times its acquisition cost within the first year. */
export const HIRING_BUDGET_DIVISOR = 3;

export type HiringBudgetInputs = {
  /** Gross profit one productive rep generates in a year. */
  grossProfitPerRep: number | null;
  /** Share of hires who become productive, as a fraction. */
  productiveShare: number | null;
};

export type HiringBudget = {
  /** Gross profit per productive rep per year x share of hires who become productive. */
  expectedFirstYearGrossProfit: number | null;
  /** Expected first-year gross profit per hire / 3. A ceiling, not a target. */
  ceiling: number | null;
};

const usable = (n: number | null): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export function hiringBudget(i: HiringBudgetInputs): HiringBudget {
  if (!usable(i.grossProfitPerRep) || !usable(i.productiveShare) || i.productiveShare > 1) return { expectedFirstYearGrossProfit: null, ceiling: null };
  const expected = i.grossProfitPerRep * i.productiveShare;
  return { expectedFirstYearGrossProfit: expected, ceiling: expected / HIRING_BUDGET_DIVISOR };
}
