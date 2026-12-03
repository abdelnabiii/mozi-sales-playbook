import { forbidden } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EligibilityReminder } from '@/components/EligibilityReminder';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { promotionCriteria } from '@/lib/content-tables';
import { queryOne } from '@/lib/db';
import { averageDialMinutes, dialHoursText } from '@/lib/dial-time';
import { addMonthsToKey } from '@/lib/periods';
import { getTimezone, placeholders } from '@/lib/settings';
import { requireRep } from '@/lib/team-data';
import { bucketedCounts, reportedDialMinutes } from '@/lib/team-metrics';
import { dayKey, formatDate, zonedToUtc } from '@/lib/time';
import type { PromotionResults } from '@/lib/training';
import { quarterMonths, quarterOf, recentQuarters } from '@/lib/training';
import { chapter09, promotionThresholds } from '@/lib/training-data';
import { savePromotionReviewAction } from '../actions';

export const metadata = { title: 'Promotion checklist' };

type Review = { id: number; results: PromotionResults; eligible: boolean; review_date: string; missed: string | null; restart_from: string | null; told_on: string | null; reviewer_name: string | null };

const pct = (top: number, bottom: number) => (bottom > 0 ? String(Math.round((top / bottom) * 1000) / 10) : '');

export default async function PromotionReviewPage({ params, searchParams }: { params: Promise<{ repId: string }>; searchParams: Promise<{ quarter?: string }> }) {
  const user = await requireRole('manager', 'exec');
  const { rep, canManage } = await requireRep(user, (await params).repId);
  if (!canManage) forbidden();
  const [zone, team, thresholds] = await Promise.all([getTimezone(), placeholders(), promotionThresholds()]);
  const today = dayKey(new Date(), zone);
  const asked = (await searchParams).quarter ?? '';
  const quarter = quarterMonths(asked) ? asked : recentQuarters(today, 2)[1];
  const months = quarterMonths(quarter) as string[];
  const buckets = months.map((month) => ({ start: zonedToUtc(`${month}-01T00:00`, zone) as Date, end: zonedToUtc(`${addMonthsToKey(`${month}-01`, 1)}T00:00`, zone) as Date }));
  const [review, cube, dial] = await Promise.all([
    queryOne<Review>(
      `select p.id, p.results, p.eligible, p.review_date::text as review_date, p.missed, p.restart_from::text as restart_from, p.told_on::text as told_on, u.name as reviewer_name
         from promotion_reviews p left join users u on u.id = p.reviewer_id where p.rep_id = $1 and p.quarter = $2`,
      [rep.id, quarter],
    ),
    bucketedCounts([rep.id], buckets),
    reportedDialMinutes(rep.id, months.map((month) => ({ fromDay: `${month}-01`, toDay: addMonthsToKey(`${month}-01`, 1) }))),
  ]);
  // Dial time: the month's average of the dial minutes the rep typed on their end-of-day reports,
  // per working day reported, in hours.
  const dialAverages = dial.map(averageDialMinutes);
  const criteria = promotionCriteria(chapter09());
  // What the records give for each month, in the order of the playbook's list: dial time from the
  // rep's end-of-day reports; closed sets, show rate and close rate on the rep's sets are counted.
  const counted = months.map((_, i) => {
    const c = cube.get(rep.id, i);
    return [dialHoursText(dialAverages[i].minutes) || null, String(c.set_closes), pct(c.shows, c.shows + c.no_shows), pct(c.set_closes, c.shows)] as (string | null)[];
  });
  const monthLabel = (key: string) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-15T00:00:00Z`));
  const future = months.map((month) => `${month}-01` > today);
  const inProgress = quarter === quarterOf(today);
  let numeric = -1;

  return (
    <>
      <PageHeader
        title={`Promotion checklist: ${rep.name}`}
        description={`Setter to closer, ${quarter.replace('-', ' ')}.${review ? ` Last saved ${formatDate(`${review.review_date}T12:00:00Z`, 'UTC')}${review.reviewer_name ? ` by ${review.reviewer_name}` : ''}.` : ' Not saved yet.'}`}
        actions={<><LinkButton href={`/team/${rep.id}`}>Rep page</LinkButton><LinkButton href="/team/promotions">All reviews</LinkButton></>}
      />
      <TeamTabs current="promotions" />
      <p data-testid="promotion-result">
        Result: {review ? (review.eligible ? <Badge tone="good">Eligible</Badge> : <Badge tone="neutral">Not yet</Badge>) : <Badge tone="neutral">Not reviewed</Badge>}
      </p>
      <EligibilityReminder />
      {inProgress ? <p className="notice">This quarter is still in progress: every minimum must be held for one full quarter, so the review cannot be completed until it ends.</p> : null}
      <div className="split">
        <div className="split-main">
          <ActionForm action={savePromotionReviewAction} submitLabel="Save checklist" name="promotion-review">
            <input type="hidden" name="rep_id" value={rep.id} />
            <input type="hidden" name="quarter" value={quarter} />
            <Table
              caption="Monthly figures are filled in from the records where the app can count them, and can be corrected. Dial time is the monthly average of the dial minutes the rep reported at the end of each day, in hours per working day reported; it is empty for a month with no reported figure."
              head={['Criterion', 'Threshold', ...months.map(monthLabel), 'Met all 3?']}
            >
              {criteria.map((c) => {
                if (c.needsThreshold) numeric += 1;
                const index = numeric;
                const threshold = c.needsThreshold ? thresholds[index] : null;
                const saved = review?.results.criteria?.[c.key];
                return (
                  <tr key={c.key} data-criterion={c.key}>
                    <td><Md text={c.criterion} values={team} />{c.needsThreshold ? <><br /><span className="muted">{index === 0 ? `Reported: hours a day, averaged over ${dialAverages.map((d) => d.days).join(', ')} reported days in the three months` : index === 1 ? 'Counted: sales from appointments this rep set' : index === 2 ? 'Counted: shows / (shows + no-shows), %' : 'Counted: closed sets / shows, %'}</span></> : null}</td>
                    <td>
                      {c.needsThreshold ? (threshold === null ? <span className="muted" data-threshold="unset">Not set</span> : <span data-threshold="set">{threshold}{index >= 2 ? '%' : ''}</span>) : <Md text={c.threshold} values={team} />}
                      <br /><span className="muted">Source team: <Md text={c.sourceFigure} values={team} /></span>
                    </td>
                    {months.map((month, m) => {
                      const key = `m${m + 1}` as 'm1' | 'm2' | 'm3';
                      const name = `${key}_${c.key}`;
                      const label = `${c.criterion.replace(/[`*]/g, '')}: ${monthLabel(month)}`;
                      if (!c.needsThreshold) {
                        return (
                          <td key={month}>
                            <select name={name} defaultValue={saved?.[key] ?? ''} aria-label={label}><option value="">Not recorded</option><option value="yes">Yes</option><option value="no">No</option></select>
                          </td>
                        );
                      }
                      const prefill = future[m] ? '' : (counted[m][index] ?? '');
                      return <td key={month}><input name={name} className="small-input" maxLength={40} defaultValue={saved ? saved[key] : prefill} aria-label={label} data-prefilled={!saved && prefill !== '' ? 'yes' : 'no'} /></td>;
                    })}
                    <td><input type="checkbox" name={`met_${c.key}`} defaultChecked={saved?.met === true} aria-label={`${c.criterion.replace(/[`*]/g, '')}: met all three months`} /></td>
                  </tr>
                );
              })}
            </Table>

            <h3>Values, with one observed example each</h3>
            <Table head={['Value', 'Observed example', 'Shown?']}>
              {[0, 1, 2].map((i) => {
                const saved = review?.results.values?.[i];
                return (
                  <tr key={i} data-value-row={i}>
                    <td><input name={`value_name_${i}`} maxLength={120} defaultValue={saved?.name ?? ''} aria-label={`Value ${i + 1}`} /></td>
                    <td><input name={`value_example_${i}`} maxLength={600} defaultValue={saved?.example ?? ''} aria-label={`Value ${i + 1}: observed example`} /></td>
                    <td><input type="checkbox" name={`value_met_${i}`} defaultChecked={saved?.met === true} aria-label={`Value ${i + 1}: shown`} /></td>
                  </tr>
                );
              })}
            </Table>

            <div className="form-grid">
              <div className="field"><label htmlFor="review_date">Reviewed on</label><input id="review_date" name="review_date" type="date" required defaultValue={review?.review_date ?? today} /></div>
              <div className="field"><label htmlFor="told_on">Told to the rep on</label><input id="told_on" name="told_on" type="date" defaultValue={review?.told_on ?? ''} /></div>
              <div className="field"><label htmlFor="missed">If not yet: the criterion missed and the month it was missed</label><input id="missed" name="missed" maxLength={500} defaultValue={review?.missed ?? ''} /></div>
              <div className="field"><label htmlFor="restart_from">The quarter restarts from</label><input id="restart_from" name="restart_from" type="date" defaultValue={review?.restart_from ?? ''} /></div>
            </div>
            <p className="muted">Eligible only if every box is ticked. The app works the result out when the checklist is saved.</p>
          </ActionForm>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="09" heading="Promotion checklist" open />
          <ScriptPanel chapter="09" heading="Eligibility is not a guarantee" open />
          <ScriptPanel chapter="09" heading="What eligibility unlocks" />
        </aside>
      </div>
    </>
  );
}
