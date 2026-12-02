import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { requireRole } from '@/lib/auth';
import { listPeople } from '@/lib/lead-data';
import { ImportForm } from './ImportForm';

export const metadata = { title: 'Import leads' };

export default async function ImportLeadsPage() {
  await requireRole('manager', 'exec');
  const setters = await listPeople('setter');
  return (
    <>
      <PageHeader
        title="Import leads"
        description="Upload a CSV file, check the preview, then import. Leads already in the system (the same email or phone number) are skipped."
        actions={<LinkButton href="/leads">Back to leads</LinkButton>}
      />
      <ImportForm setters={setters} />
    </>
  );
}
