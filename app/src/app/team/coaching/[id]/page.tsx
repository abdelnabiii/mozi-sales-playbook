import { forbidden, notFound } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { TeamTabs } from '@/components/TeamTabs';
import { requireUser } from '@/lib/auth';
import { coachingTemplate } from '@/lib/content-tables';
import { isLeader } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { bucketedCounts } from '@/lib/team-metrics';
import { canManageRep, canViewRep } from '@/lib/team-rules';
import { dayKey, formatDate, zonedToUtc } from '@/lib/time';
import { coachingActual, coachingWeeks } from '@/lib/training';
import { chapter09 } from '@/lib/training-data';
import { saveCoachingPlanAction } from '../actions';
import { CoachingFields } from '../CoachingFields';
import { getPlan, OUTCOME_LABELS } from '../data';

export const metadata = { title: 'Coaching plan' };

export default async function CoachingPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  const plan = await getPlan(Number(id));
  // A rep reads only their own plan; a manager only their team's. Anyone else gets the 403 page whether or not the plan exists.
  const rep = plan ? { id: plan.rep_id, manager_id: plan.rep_manager_id } : null;
  if (!plan || !canViewRep(user, rep)) {
    if (!plan && isLeader(user)) notFound();
    forbidden();
  }
  const canManage = canManageRep(user, rep);
  const day = (key: string) => formatDate(`${key}T12:00:00Z`, 'UTC');
  const template = coachingTemplate(chapter09());

  // The plan's two weeks, counted from the same shared query as every other figure (test leads left out).
  const zone = await getTimezone();
  const weeks = coachingWeeks(plan.start_date, plan.end_date, dayKey(new Date(), zone)).filter((week) => week.started);
  const cube = await bucketedCounts([plan.rep_id], weeks.map((week) => ({ start: zonedToUtc(`${week.startKey}T00:00`, zone) as Date, end: zonedToUtc(`${week.endKey}T00:00`, zone) as Date })));
  const counted: Record<string, Record<string, string>> = {};
  for (const row of template.targetRows) {
    weeks.forEach((week, i) => {
      const value = coachingActual(row.label, cube.get(plan.rep_id, i));
      if (value !== null) counted[row.key] = { ...counted[row.key], [week.cell]: value };
    });
  }

  return (
    <>
      <PageHeader
        title={`Coaching plan: ${plan.rep_name}`}
        description={`${day(plan.start_date)} to ${day(plan.end_date)}${plan.manager_name ? `, with ${plan.manager_name}` : ''}.${canManage ? '' : ' Your own plan, read-only.'}`}
        actions={<LinkButton href="/team/coaching">All coaching plans</LinkButton>}
      />
      {isLeader(user) ? <TeamTabs current="coaching" /> : null}
      <p>{plan.outcome ? <Badge tone={plan.outcome === 'met' ? 'good' : plan.outcome === 'extended' ? 'warn' : 'bad'}>{OUTCOME_LABELS[plan.outcome]}</Badge> : <Badge tone="accent">Running</Badge>}</p>
      <div className="split">
        <div className="split-main">
          {canManage ? (
            <ActionForm action={saveCoachingPlanAction} submitLabel="Save coaching plan" name="coaching-plan">
              <input type="hidden" name="id" value={plan.id} />
              <CoachingFields template={template} plan={plan} counted={counted} />
            </ActionForm>
          ) : (
            <div className="form form-wide" data-form="coaching-plan-readonly">
              <CoachingFields template={template} plan={plan} counted={counted} readOnly />
            </div>
          )}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="09" heading="Two-week coaching plan" />
          <ScriptPanel chapter="09" heading="Feedback must be observable" />
        </aside>
      </div>
    </>
  );
}
