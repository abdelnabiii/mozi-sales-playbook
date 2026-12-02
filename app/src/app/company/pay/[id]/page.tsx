import { notFound } from 'next/navigation';
import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import type { PlanInputs } from '@/lib/pay';
import { fillTemplate, formatMoney, formatShare, planResults, planTemplateValues, readTiers } from '@/lib/pay';
import { payPlanTemplate } from '@/lib/pay-content';
import { getTimezone, placeholders } from '@/lib/settings';
import { chapterMarkdown } from '@/lib/team-data';
import { formatDate } from '@/lib/time';
import { CompanyTabs } from '../../CompanyTabs';

export const metadata = { title: 'Pay plan' };

export default async function PayPlanPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('exec');
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  const plan = await queryOne<{ id: number; name: string; inputs: PlanInputs; updated_at: Date }>(`select id, name, inputs, updated_at from pay_plans where id = $1`, [Number(id)]);
  if (!plan) notFound();
  const [zone, team] = await Promise.all([getTimezone(), placeholders()]);
  // Worked out again from the stored inputs, so the page never shows a stale figure.
  const results = planResults(plan.inputs);
  const tiers = readTiers(plan.inputs);
  const filled = fillTemplate(payPlanTemplate(chapterMarkdown('08')), planTemplateValues(plan.inputs, results, team.COMPANY));
  const closer = plan.inputs.kind === 'closer';
  const figures = closer ? results.closer : results.setter;

  return (
    <>
      <PageHeader
        title={plan.name}
        description={`A ${closer ? 'closer' : 'setter'} pay plan, last saved ${formatDate(plan.updated_at, zone)}. Top management only.`}
        actions={<><LinkButton href={`/company/pay?plan=${plan.id}`}>Edit in the calculators</LinkButton><LinkButton href="/company/pay">All plans</LinkButton></>}
      />
      <CompanyTabs current="pay" />
      <div className="split">
        <div className="split-main">
          <h2 className="section-title">The plan in plain English</h2>
          <p className="muted">The playbook&apos;s one-page layout, filled from this plan. Anything still in square brackets was not given: complete it before the plan is signed.</p>
          <pre className="pay-plan" data-testid="pay-plan-summary">{filled}</pre>

          <h2 className="section-title">Figures behind the plan</h2>
          <Table head={['Figure', 'Value']}>
            <tr><td>Fixed pay per year</td><td className="num">{formatMoney(figures.fixedPay)}</td></tr>
            <tr><td>Variable pay per year at target</td><td className="num">{formatMoney(figures.variablePerYear)}</td></tr>
            <tr><td>{closer ? 'Expected closes per week' : 'Expected closed sales per month'}</td><td className="num">{formatMoney(closer ? results.closer.closesPerWeek : results.setter.closesPerMonth)}</td></tr>
            <tr><td>Rate per sale</td><td className="num" data-testid="plan-rate">{formatMoney(figures.ratePerSale)}</td></tr>
            <tr><td>Annual check: total equals on-target earnings</td><td className="num">{figures.annualCheck === null ? '–' : figures.annualCheck ? 'Yes' : 'No'}</td></tr>
          </Table>
          {tiers.tiers.length > 0 ? (
            <>
              <h2 className="section-title">Tiers</h2>
              <Table head={['Tier', 'First sale', 'Last sale', 'Rate per sale', 'Sales in tier', 'Payout for tier']}>
                {tiers.tiers.map((tier, index) => (
                  <tr key={index}>
                    <td>{index + 1}</td><td className="num">{formatMoney(tier.first)}</td><td className="num">{formatMoney(tier.last)}</td><td className="num">{formatMoney(tier.rate)}</td>
                    <td className="num">{results.tiers.rows[index]?.sales ?? 0}</td><td className="num">{formatMoney(results.tiers.rows[index]?.payout ?? null)}</td>
                  </tr>
                ))}
              </Table>
              <p className="muted">
                At {formatMoney(tiers.sales)} sales in the period: total {formatMoney(results.tiers.total)}, blended average {formatMoney(results.tiers.blended)} per sale
                {results.tiers.difference === null ? '' : `, ${formatShare(results.tiers.difference)} from the flat rate of ${formatMoney(tiers.flatRate)}`}.
                {results.tiers.withinTolerance === null ? ' No tolerance was set, so the design check was not run.' : results.tiers.withinTolerance ? ' Within the tolerance set.' : ' Outside the tolerance set.'}
              </p>
            </>
          ) : null}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="08" heading="Pay plan on one page" open />
          <ScriptPanel chapter="08" heading="When to introduce tiers" />
        </aside>
      </div>
    </>
  );
}
