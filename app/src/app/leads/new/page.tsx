import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { requireUser } from '@/lib/auth';
import { listPeople } from '@/lib/lead-data';
import { hasRole, isLeader } from '@/lib/roles';
import { NewLeadForm } from './NewLeadForm';

export const metadata = { title: 'Add a lead' };

export default async function NewLeadPage() {
  const user = await requireUser();
  const leader = isLeader(user);
  const setter = hasRole(user, 'setter');
  const setters = leader ? await listPeople('setter') : setter ? [{ id: user.id, name: `${user.name} (me)` }] : [];
  return (
    <>
      <PageHeader
        title="Add a lead"
        description="For a referral, a walk-in, a name from a cold list or an opt-in taken by hand. Leads from the website arrive on their own through the intake address."
        actions={<LinkButton href="/leads">Back to leads</LinkButton>}
      />
      <NewLeadForm setters={setters} defaultSetterId={setter ? user.id : null} canAssign={leader || setter} />
      {!leader && !setter ? <p className="muted">You will be the closer on this lead.</p> : null}
    </>
  );
}
