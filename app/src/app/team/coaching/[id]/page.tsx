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
import { canManageRep, canViewRep } from '@/lib/team-rules';
import { formatDate } from '@/lib/time';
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
              <CoachingFields template={template} plan={plan} />
            </ActionForm>
          ) : (
            <div className="form form-wide" data-form="coaching-plan-readonly">
              <CoachingFields template={template} plan={plan} readOnly />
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
