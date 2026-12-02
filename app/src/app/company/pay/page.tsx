import Link from 'next/link';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import type { PlanInputs, PlanResults } from '@/lib/pay';
import { emptyPlan, formatMoney } from '@/lib/pay';
import { payCalculatorContent } from '@/lib/pay-content';
import { getTimezone } from '@/lib/settings';
import { chapterMarkdown } from '@/lib/team-data';
import { formatDate } from '@/lib/time';
import { CompanyTabs } from '../CompanyTabs';
import { deletePayPlanAction } from './actions';
import { PayCalculators } from './PayCalculators';

export const metadata = { title: 'Pay' };

type PlanRow = { id: number; name: string; inputs: PlanInputs; results: PlanResults; updated_at: Date; created_by_name: string | null };

export default async function PayPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  // Chapter 08 is top management only: nothing on this page is reachable by a manager or a rep.
  await requireRole('exec');
  const params = await searchParams;
  const [zone, plans, editing] = await Promise.all([
    getTimezone(),
    query<PlanRow>(`select p.id, p.name, p.inputs, p.results, p.updated_at, u.name as created_by_name from pay_plans p left join users u on u.id = p.created_by order by p.updated_at desc`),
    /^\d{1,15}$/.test(params.plan ?? '') ? queryOne<PlanRow>(`select id, name, inputs, results, updated_at, null as created_by_name from pay_plans where id = $1`, [Number(params.plan)]) : null,
  ]);
  const content = payCalculatorContent(chapterMarkdown('08'));
  // A stored plan is merged over the blank one, so a plan saved before a field existed still opens.
  const EMPTY_PLAN = emptyPlan();
  const initial: PlanInputs = editing ? { ...EMPTY_PLAN, ...editing.inputs, closer: { ...EMPTY_PLAN.closer, ...editing.inputs.closer }, setter: { ...EMPTY_PLAN.setter, ...editing.inputs.setter }, text: { ...EMPTY_PLAN.text, ...editing.inputs.text } } : EMPTY_PLAN;

  return (
    <>
      <PageHeader title="Pay" description="The closer, setter and tier calculators of playbook chapter 08. Top management only. No rate is set by the app: every figure is yours, and nothing here is shown to managers or reps." />
      <CompanyTabs current="pay" />
      <div className="split">
        <div className="split-main">
          <h2 className="section-title">Saved plans</h2>
          {plans.rows.length === 0 ? (
            <EmptyState title="No saved plans">Work a plan out below, name it and save it.</EmptyState>
          ) : (
            <Table head={['Plan', 'For', 'Rate per sale', 'Updated', '']}>
              {plans.rows.map((plan) => (
                <tr key={plan.id} data-plan-id={plan.id}>
                  <td><Link href={`/company/pay/${plan.id}`}>{plan.name}</Link></td>
                  <td>{plan.inputs.kind === 'setter' ? 'Setter' : 'Closer'}</td>
                  <td className="num">{formatMoney((plan.inputs.kind === 'setter' ? plan.results.setter : plan.results.closer)?.ratePerSale ?? null)}</td>
                  <td>{formatDate(plan.updated_at, zone)}{plan.created_by_name ? ` by ${plan.created_by_name}` : ''}</td>
                  <td className="cell-actions">
                    <Link href={`/company/pay?plan=${plan.id}`}>Edit</Link>
                    <form action={deletePayPlanAction}><input type="hidden" name="id" value={plan.id} /><button type="submit" className="link-button">Delete</button></form>
                  </td>
                </tr>
              ))}
            </Table>
          )}
          {editing ? <p className="notice">Editing the saved plan &quot;{editing.name}&quot;. <Link href="/company/pay">Start a new plan instead</Link></p> : null}
          <PayCalculators key={editing?.id ?? 'new'} content={content} initial={initial} planId={editing?.id ?? null} planName={editing?.name ?? ''} />
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="08" heading="The pay calculator" open />
          <ScriptPanel chapter="08" heading="The tier calculator" />
          <ScriptPanel chapter="08" heading="Pay everyone on closed sales" />
          <ScriptPanel chapter="08" heading="Self-generated deals" />
          <ScriptPanel chapter="08" heading="If a percentage is unavoidable" />
        </aside>
      </div>
    </>
  );
}
