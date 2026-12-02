import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { renderMarkdown } from '@/lib/content';
import { managerChecklist } from '@/lib/content-tables';
import { queryOne } from '@/lib/db';
import { getTimezone, placeholders } from '@/lib/settings';
import { chapterMarkdown, getStalledDays, listReps, loadRamp, needsReview, reviewQueue, scopeIds, stalledDeals } from '@/lib/team-data';
import { dayKey, formatDate } from '@/lib/time';
import { ManagerChecklistForm } from '../TeamForms';

export const metadata = { title: 'Manager: today' };

export default async function ManagerTodayPage() {
  const user = await requireRole('manager', 'exec');
  const now = new Date();
  const [zone, reps, stalled, team] = await Promise.all([getTimezone(), listReps(user), getStalledDays(), placeholders()]);
  const day = dayKey(now, zone);
  const ids = reps.map((rep) => rep.id);
  const scope = scopeIds(user, reps);
  const [saved, submitted, deals, queue, ramps] = await Promise.all([
    queryOne<{ ticked: string[] }>(`select ticked from manager_checklists where user_id = $1 and day = $2`, [user.id, day]),
    queryOne<{ n: number }>(`select count(*)::int as n from eod_reports where day = $1 and user_id = any($2)`, [day, ids]),
    stalledDeals(scope, stalled.days, now),
    reviewQueue(scope),
    loadRamp(reps, zone, now),
  ]);
  const ticked = new Set(saved?.ticked ?? []);
  const live = {
    reports: `${submitted?.n ?? 0} of ${reps.length} reports submitted`,
    stalled: `${deals.filter(needsReview).length} stalled deals to review`,
    reviews: `${queue.length} calls waiting for review`,
    ramp: `${reps.filter((rep) => (ramps.get(rep.id) ?? []).some((ramp) => ramp.behind)).length} reps behind their gate`,
  };
  // The counts sit beside the checklist blocks they belong to. Blocks are matched by the playbook's own block names.
  const liveFor = (block: string, item: string): string | null => {
    const name = block.toLowerCase();
    if (name === 'end of day' && /reports/i.test(item)) return live.reports;
    if (name === 'pipeline inspection') return live.stalled;
    if (name === 'group call review') return live.reviews;
    if (name === 'office hours') return live.ramp;
    return null;
  };
  const rows = managerChecklist(chapterMarkdown('10')).map((item) => ({
    key: item.key,
    block: item.block,
    itemHtml: renderMarkdown(item.item, team).trim().replace(/^<p>/, '').replace(/<\/p>$/, ''),
    checked: ticked.has(item.key),
    live: liveFor(item.block, item.item),
  }));

  return (
    <>
      <PageHeader
        title="Manager: today"
        description={`${formatDate(now, zone)} (${zone}). Your own checklist for the day; ${ticked.size} of ${rows.length} ticked.`}
        actions={<LinkButton href="/daily/team">Who has submitted today</LinkButton>}
      />
      <TeamTabs current="today" />
      <dl className="tiles" aria-label="Live counts">
        <div className="tile" data-live-count="reports"><dt>End-of-day reports</dt><dd className="tile-value">{submitted?.n ?? 0}<span className="counter-of"> of {reps.length}</span></dd><dd className="tile-line"><a href="/daily/team">Open the list</a></dd></div>
        <div className="tile" data-live-count="stalled"><dt>Stalled deals to review</dt><dd className="tile-value">{deals.filter(needsReview).length}</dd><dd className="tile-line"><a href="/team/pipeline">Pipeline inspection</a></dd></div>
        <div className="tile" data-live-count="reviews"><dt>Calls waiting for review</dt><dd className="tile-value">{queue.length}</dd><dd className="tile-line"><a href="/team/reviews">Call review</a></dd></div>
        <div className="tile" data-live-count="ramp"><dt>Reps behind their gate</dt><dd className="tile-value">{reps.filter((rep) => (ramps.get(rep.id) ?? []).some((ramp) => ramp.behind)).length}</dd><dd className="tile-line"><a href="/team/ramp">Ramp</a></dd></div>
      </dl>
      <div className="split">
        <div className="split-main">
          <ManagerChecklistForm day={day} rows={rows} />
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="10" heading="The manager's day" />
          <ScriptPanel chapter="10" heading="Block 1: morning review" />
          <ScriptPanel chapter="10" heading="Block 14: end of day" />
        </aside>
      </div>
    </>
  );
}
