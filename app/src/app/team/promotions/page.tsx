import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { Badge } from '@/components/Badge';
import { EligibilityReminder } from '@/components/EligibilityReminder';
import { EmptyState } from '@/components/EmptyState';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { labelledParagraph, promotionCriteria } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { isExec } from '@/lib/roles';
import { getTimezone, placeholders } from '@/lib/settings';
import { listReps } from '@/lib/team-data';
import { dayKey, formatDate } from '@/lib/time';
import { recentQuarters } from '@/lib/training';
import { chapter09, promotionThresholds } from '@/lib/training-data';
import { savePromotionThresholdsAction } from './actions';

export const metadata = { title: 'Promotions' };

type Row = { id: number; rep_id: number; rep_name: string; quarter: string; eligible: boolean; review_date: string; reviewer_name: string | null; missed: string | null };

export default async function PromotionsPage() {
  const user = await requireRole('manager', 'exec');
  const [zone, team, reps, thresholds] = await Promise.all([getTimezone(), placeholders(), listReps(user), promotionThresholds()]);
  const ids = reps.map((rep) => rep.id);
  const { rows } = await query<Row>(
    `select p.id, p.rep_id, r.name as rep_name, p.quarter, p.eligible, p.review_date::text as review_date, u.name as reviewer_name, p.missed
       from promotion_reviews p join users r on r.id = p.rep_id left join users u on u.id = p.reviewer_id
      where p.rep_id = any($1) order by p.quarter desc, lower(r.name)`,
    [ids],
  );
  const md = chapter09();
  const criteria = promotionCriteria(md);
  const quarters = recentQuarters(dayKey(new Date(), zone), 5);
  const setters = reps.filter((rep) => rep.roles.includes('setter'));
  const reminder = labelledParagraph(md, 'Promotion criteria', 'Sustained for a full quarter');
  let n = -1;

  return (
    <>
      <PageHeader title="Promotions" description="The promotion checklist, setter to closer: one review per rep per quarter. A rep is eligible only when every box is ticked." />
      <TeamTabs current="promotions" />
      <EligibilityReminder />
      <div className="split">
        <div className="split-main">
          <h2 className="section-title">Start or open a review</h2>
          {setters.length === 0 ? (
            <EmptyState title="You manage no setters" />
          ) : (
            <form method="get" action="/team/promotions/open" className="inline-form" data-form="open-review">
              <div className="field">
                <label htmlFor="open-rep">Rep</label>
                <select id="open-rep" name="rep" required defaultValue="">
                  <option value="">Choose a setter</option>
                  {setters.map((rep) => <option key={rep.id} value={rep.id}>{rep.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="open-quarter">Quarter reviewed</label>
                <select id="open-quarter" name="quarter" defaultValue={quarters[1]}>
                  {quarters.map((quarter) => <option key={quarter} value={quarter}>{quarter.replace('-', ' ')}</option>)}
                </select>
              </div>
              <button type="submit" className="button button-primary">Open the checklist</button>
            </form>
          )}

          <h2 className="section-title">Reviews</h2>
          {rows.length === 0 ? (
            <EmptyState title="No promotion reviews yet" />
          ) : (
            <Table head={['Rep', 'Quarter', 'Result', 'Criterion missed', 'Reviewed', '']}>
              {rows.map((row) => (
                <tr key={row.id} data-review-id={row.id}>
                  <td><Link href={`/team/${row.rep_id}`}>{row.rep_name}</Link></td>
                  <td>{row.quarter.replace('-', ' ')}</td>
                  <td>{row.eligible ? <Badge tone="good">Eligible</Badge> : <Badge tone="neutral">Not yet</Badge>}</td>
                  <td>{row.missed}</td>
                  <td>{formatDate(`${row.review_date}T12:00:00Z`, 'UTC')}{row.reviewer_name ? ` by ${row.reviewer_name}` : ''}</td>
                  <td className="cell-actions"><Link href={`/team/promotions/${row.rep_id}?quarter=${row.quarter}`}>Open</Link></td>
                </tr>
              ))}
            </Table>
          )}

          <h2 className="section-title">Thresholds</h2>
          <p className="muted">The playbook leaves each threshold for the business to define, so each is empty until top management sets it. {reminder ? <Md text={reminder} values={team} /> : null}</p>
          {isExec(user) ? (
            <ActionForm action={savePromotionThresholdsAction} submitLabel="Save thresholds" name="promotion-thresholds">
              <Table head={['Criterion', "Source team's figure", 'Your threshold']}>
                {criteria.filter((c) => c.needsThreshold).map((c, i) => (
                  <tr key={c.key}>
                    <td><label htmlFor={`threshold_${i}`}><Md text={c.criterion} values={team} /></label></td>
                    <td><Md text={c.sourceFigure} values={team} /></td>
                    <td><input id={`threshold_${i}`} name={`threshold_${i}`} className="small-input" inputMode="decimal" maxLength={8} defaultValue={thresholds[i] === null ? '' : String(thresholds[i])} /> <span className="muted">{i === 0 ? 'hours' : i === 1 ? 'a month' : '%'}</span></td>
                  </tr>
                ))}
              </Table>
            </ActionForm>
          ) : (
            <Table head={['Criterion', 'Threshold', "Source team's figure"]}>
              {criteria.map((c) => {
                if (c.needsThreshold) n += 1;
                const value = c.needsThreshold ? thresholds[n] : null;
                return (
                  <tr key={c.key}>
                    <td><Md text={c.criterion} values={team} /></td>
                    <td>{c.needsThreshold ? (value === null ? <span className="muted">Not set</span> : value) : <Md text={c.threshold} values={team} />}</td>
                    <td><Md text={c.sourceFigure} values={team} /></td>
                  </tr>
                );
              })}
            </Table>
          )}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="09" heading="Promotion criteria" open />
          <ScriptPanel chapter="09" heading="Setter to closer" />
        </aside>
      </div>
    </>
  );
}
