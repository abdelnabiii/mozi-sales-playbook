import Link from 'next/link';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { listChapters } from '@/lib/content';
import { canSee } from '@/lib/roles';

export const metadata = { title: 'Playbook' };

export default async function PlaybookPage() {
  const user = await requireUser();
  const chapters = listChapters().filter((chapter) => canSee(user, chapter.num));
  return (
    <>
      <PageHeader title="Playbook" description="The chapters for your role, with your team's details filled in." />
      {chapters.length === 0 ? (
        <EmptyState title="No chapters to show" />
      ) : (
        <Table head={['Chapter', 'Title']}>
          {chapters.map((chapter) => (
            <tr key={chapter.num}>
              <td style={{ width: '6rem' }}>{chapter.num}</td>
              <td>
                <Link href={`/playbook/${chapter.num}`}>{chapter.title}</Link>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
