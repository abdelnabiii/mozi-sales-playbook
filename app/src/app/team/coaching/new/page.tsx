import { ActionForm } from '@/components/ActionForm';
import { gateLabel } from '@/components/GateList';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { coachingTemplate, rampGateRows } from '@/lib/content-tables';
import { getTimezone } from '@/lib/settings';
import { listReps, loadRamp } from '@/lib/team-data';
import { addDaysToKey, dayKey } from '@/lib/time';
import { chapter09 } from '@/lib/training-data';
import { saveCoachingPlanAction } from '../actions';
import { CoachingFields } from '../CoachingFields';

export const metadata = { title: 'New coaching plan' };

export default async function NewCoachingPlanPage({ searchParams }: { searchParams: Promise<{ rep?: string }> }) {
  const user = await requireRole('manager', 'exec');
  const [zone, reps, params] = await Promise.all([getTimezone(), listReps(user), searchParams]);
  const chosen = reps.find((rep) => String(rep.id) === params.rep);
  const today = dayKey(new Date(), zone);
  // When the plan is opened from a rep who is behind, name the gate they are at.
  let missed = '';
  if (chosen) {
    const behind = ((await loadRamp([chosen], zone)).get(chosen.id) ?? []).find((ramp) => ramp.behind);
    if (behind?.current) {
      const label = gateLabel(rampGateRows(chapter09(), behind.track), behind.track, behind.current).replace(/[`*]/g, '');
      missed = `${behind.track === 'setter' ? 'Setter' : 'Closer'} ramp: ${label}`;
    }
  }
  return (
    <>
      <PageHeader title="New coaching plan" description="The playbook's two-week plan for a rep who is one week behind the gates or targets: one behaviour, clear targets, daily commitments." />
      <TeamTabs current="coaching" />
      <div className="split">
        <div className="split-main">
          <ActionForm action={saveCoachingPlanAction} submitLabel="Create coaching plan" name="coaching-plan">
            <div className="field">
              <label htmlFor="rep_id">Rep</label>
              <select id="rep_id" name="rep_id" defaultValue={chosen?.id ?? ''} required>
                <option value="">Choose a person you manage</option>
                {reps.map((rep) => <option key={rep.id} value={rep.id}>{rep.name}</option>)}
              </select>
            </div>
            <CoachingFields template={coachingTemplate(chapter09())} defaults={{ start: today, end: addDaysToKey(today, 13), missed }} />
          </ActionForm>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="09" heading="Two-week coaching plan" open />
          <ScriptPanel chapter="09" heading="Feedback must be observable" open />
          <ScriptPanel chapter="09" heading="Decision table" />
        </aside>
      </div>
    </>
  );
}
