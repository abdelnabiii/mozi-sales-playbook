import { ActionForm } from '@/components/ActionForm';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { requireRole } from '@/lib/auth';
import { matchRows } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { chapter07, sourceOptions } from '@/lib/hiring-data';
import { isExec } from '@/lib/roles';
import { placeholders } from '@/lib/settings';
import { addApplicantAction } from '../actions';
import { ApplicantFields } from '../ApplicantFields';
import { HiringTabs } from '../HiringTabs';

export const metadata = { title: 'Add applicant' };

export default async function NewApplicantPage() {
  const user = await requireRole('manager', 'exec');
  const [team, people] = await Promise.all([placeholders(), query<{ id: number; name: string }>(`select id, name from users where active order by lower(name)`)]);
  return (
    <>
      <PageHeader title="Add applicant" description="For a candidate who did not come through the public form. They start at the first stage like everyone else." />
      <HiringTabs current="new" exec={isExec(user)} />
      <div className="split">
        <div className="split-main">
          <ActionForm action={addApplicantAction} submitLabel="Add applicant" name="add-applicant">
            <ApplicantFields sources={sourceOptions()} people={people.rows} matches={matchRows(chapter07())} values={team} />
          </ActionForm>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="07" heading="Three matches plus one year" open />
          <ScriptPanel chapter="07" heading="Candidate sources" />
          <ScriptPanel chapter="07" heading="The 60-second video" />
        </aside>
      </div>
    </>
  );
}
