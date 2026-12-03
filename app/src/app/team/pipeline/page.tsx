import Link from 'next/link';
import { Badge } from '@/components/Badge';
import { EmptyState } from '@/components/EmptyState';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { pipelineInspection } from '@/lib/content-tables';
import type { LeadStatus } from '@/lib/leads';
import { STATUS_LABELS } from '@/lib/leads';
import { getTimezone } from '@/lib/settings';
import type { StallCategory, StalledDeal } from '@/lib/team-data';
import { chapterMarkdown, getStalledDays, listReps, MISSED_GRACE_MINUTES_APP_DEFAULT, needsReview, scopeIds, STALL_CATEGORIES, stalledDeals } from '@/lib/team-data';
import { dayKey, formatDate, formatDateTime } from '@/lib/time';
import { PipelineReviewForm } from '../TeamForms';

export const metadata = { title: 'Pipeline inspection' };

/** Which of the playbook's five things to look for each list answers (by position in the playbook's list), and what the app checks. */
const CATEGORY_INFO: Record<StallCategory, { lookFor: number; rule: (days: number) => string }> = {
  forgotten: { lookFor: 0, rule: (days) => `Working or pipeline leads with no call, message or held call logged in ${days} days.` },
  missed_follow_up: { lookFor: 1, rule: () => `Booked calls and follow-ups whose time passed more than ${MISSED_GRACE_MINUTES_APP_DEFAULT} minutes ago with nothing recorded: not held, not a no-show, not cancelled. The ${MISSED_GRACE_MINUTES_APP_DEFAULT} minutes are this app's own allowance for a call still running.` },
  no_referral_ask: { lookFor: 2, rule: () => 'Customers who have not been asked for a referral.' },
  no_show: { lookFor: 3, rule: () => 'No-shows with no call or message logged since the missed call.' },
  handover: { lookFor: 4, rule: () => 'Upcoming setter-booked calls with no call note, or no closer reply logged in the three-way thread.' },
};
const HANDOVER_DETAIL: Record<string, string> = { no_note: 'No call note', no_reply: 'No closer reply logged', both: 'No call note and no closer reply logged' };

export default async function PipelinePage() {
  const user = await requireRole('manager', 'exec');
  const now = new Date();
  const [zone, reps, stalled] = await Promise.all([getTimezone(), listReps(user), getStalledDays()]);
  const deals = await stalledDeals(scopeIds(user, reps), stalled.days, now);
  const { questions, lookFor } = pipelineInspection(chapterMarkdown('10'));
  const owners = [{ id: user.id, name: `${user.name} (me)` }, ...reps.filter((rep) => rep.id !== user.id).map((rep) => ({ id: rep.id, name: rep.name }))];
  const ownerIds = new Set(owners.map((owner) => owner.id));
  const today = dayKey(now, zone);
  const open = deals.filter(needsReview).length;

  const detail = (deal: StalledDeal) => {
    if (deal.category === 'handover') return `${HANDOVER_DETAIL[deal.detail ?? 'both']}; booked ${deal.at ? formatDateTime(deal.at, zone) : ''}`;
    if (deal.category === 'missed_follow_up') return `${deal.detail === 'follow_up' ? 'Follow-up' : 'First call'} was due ${deal.at ? formatDateTime(deal.at, zone) : ''}`;
    if (deal.category === 'no_show') return `Missed ${deal.at ? formatDateTime(deal.at, zone) : ''}`;
    if (deal.category === 'no_referral_ask') return deal.at ? `Closed ${formatDate(deal.at, zone)}` : 'Won';
    return `Last contact ${deal.last_contact_at ? formatDate(deal.last_contact_at, zone) : 'never logged'}`;
  };

  return (
    <>
      <PageHeader title="Pipeline inspection" description={`${open} stalled ${open === 1 ? 'deal needs' : 'deals need'} a review. Read the lead's own history before relying on the rep's account.`} />
      <TeamTabs current="pipeline" />
      <p className={stalled.isAppDefault ? 'notice notice-warn' : 'muted'} data-testid="stalled-days">
        {stalled.isAppDefault
          ? `A lead counts as forgotten after ${stalled.days} days without contact. That is this app's own default, not a figure from the source: top management can set the team's own number under Company, Targets.`
          : `A lead counts as forgotten after ${stalled.days} days without contact (the team's own setting).`}
      </p>
      <div className="split">
        <div className="split-main">
          {STALL_CATEGORIES.map((category) => {
            const list = deals.filter((deal) => deal.category === category);
            const info = CATEGORY_INFO[category];
            return (
              <section key={category} data-category={category} aria-labelledby={`cat-${category}`}>
                <h2 id={`cat-${category}`} className="section-title">
                  <Md text={(lookFor[info.lookFor] ?? category.replace(/_/g, ' ')).replace(/\.$/, '')} /> <span className="count">{list.length}</span>
                </h2>
                <p className="muted">{info.rule(stalled.days)}</p>
                {list.length === 0 ? (
                  <EmptyState title="Nothing stalled here" />
                ) : (
                  <Table head={['Lead', 'Status', 'Setter', 'Closer', 'What the records show', 'Review']}>
                    {list.map((deal) => {
                      const key = `${category}-${deal.lead_id}-${deal.appointment_id ?? 0}`;
                      const defaultOwner = [deal.closer_id, deal.setter_id].find((id) => id !== null && ownerIds.has(id)) ?? null;
                      return (
                        <tr key={key} data-lead-id={deal.lead_id} data-needs-review={needsReview(deal) ? 'yes' : 'no'}>
                          <td>
                            <Link href={`/leads/${deal.lead_id}`}>{deal.name}</Link>
                            {deal.company ? <div className="muted">{deal.company}</div> : null}
                          </td>
                          <td>{STATUS_LABELS[deal.status as LeadStatus] ?? deal.status}</td>
                          <td>{deal.setter_name}</td>
                          <td>{deal.closer_name}</td>
                          <td>
                            {detail(deal)}
                            {deal.category === 'missed_follow_up' && deal.appointment_id ? (
                              <div>
                                <Link href={`/appointments/${deal.appointment_id}`}>Open the call screen</Link>
                              </div>
                            ) : null}
                          </td>
                          <td>
                            {deal.review_id ? (
                              <p data-testid="latest-review">
                                <Badge tone={needsReview(deal) ? 'neutral' : 'good'}>Reviewed {deal.review_at ? formatDate(deal.review_at, zone) : ''}</Badge> Next step: {deal.review_next_step}
                                {deal.review_owner_name ? ` Owner: ${deal.review_owner_name}.` : ''}
                                {deal.review_due ? ` Due ${formatDate(`${deal.review_due}T12:00:00Z`, 'UTC')}.` : ''}
                              </p>
                            ) : null}
                            <details>
                              <summary>{deal.review_id ? 'Review again' : 'Review this deal'}</summary>
                              <PipelineReviewForm leadId={deal.lead_id} formKey={key} questions={questions} owners={owners} defaultOwner={defaultOwner} today={today} />
                            </details>
                          </td>
                        </tr>
                      );
                    })}
                  </Table>
                )}
              </section>
            );
          })}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="10" heading="Block 8: pipeline inspection" open />
        </aside>
      </div>
    </>
  );
}
