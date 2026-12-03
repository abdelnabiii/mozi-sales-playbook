import { notFound } from 'next/navigation';
import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { requireRole } from '@/lib/auth';
import { emailConfigured } from '@/lib/email';
import { query, queryOne } from '@/lib/db';
import { AdminTabs } from '../../AdminTabs';
import { ResetLinkForm } from './ResetLinkForm';
import { UserForm } from './UserForm';

export const metadata = { title: 'Edit person' };

type UserRow = { id: number; email: string; name: string; roles: string[]; manager_id: number | null; active: boolean };

export default async function EditUserPage({ params }: { params: Promise<{ id: string }> }) {
  const exec = await requireRole('exec');
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();

  const user = await queryOne<UserRow>('select id, email, name, roles, manager_id, active from users where id = $1', [
    Number(id),
  ]);
  if (!user) notFound();

  const managers = await query<{ id: number; name: string }>(
    `select id, name from users
      where active and roles && array['manager', 'exec']::text[] and id <> $1
      order by lower(name)`,
    [user.id],
  );

  return (
    <>
      <PageHeader
        title={user.name}
        description={user.email}
        actions={<LinkButton href="/admin/users">Back to people</LinkButton>}
      />
      <AdminTabs current="users" />
      <UserForm
        user={{ id: user.id, roles: user.roles, managerId: user.manager_id, active: user.active }}
        managers={managers.rows}
        isSelf={user.id === exec.id}
      />
      <h2 className="section-title">Password reset</h2>
      <p className="muted">
        Generate a one-time link. {emailConfigured() ? `It is emailed to ${user.name}, and shown once here to copy.` : `Email sending is not configured, so no email is sent: copy the link and pass it to ${user.name} yourself.`} The current password keeps working until
        the link is used.
      </p>
      <ResetLinkForm userId={user.id} disabled={!user.active} />
    </>
  );
}
