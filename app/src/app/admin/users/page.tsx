import Link from 'next/link';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { emailConfigured } from '@/lib/email';
import { query } from '@/lib/db';
import { normaliseRoles, ROLE_LABELS, roleLabels } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { formatDate } from '@/lib/time';
import { AdminTabs } from '../AdminTabs';
import { InviteForm } from './InviteForm';
import { revokeInviteAction, setActiveAction } from './actions';

export const metadata = { title: 'People' };

type UserRow = {
  id: number;
  email: string;
  name: string;
  roles: string[];
  active: boolean;
  manager_name: string | null;
};
type InviteRow = { id: number; email: string; name: string; roles: string[]; expires_at: Date; expired: boolean };

export default async function UsersPage() {
  const exec = await requireRole('exec');
  const [users, invites, zone] = await Promise.all([
    query<UserRow>(
      `select u.id, u.email, u.name, u.roles, u.active, m.name as manager_name
         from users u left join users m on m.id = u.manager_id
        order by u.active desc, lower(u.name)`,
    ),
    query<InviteRow>(
      `select id, email, name, roles, expires_at, expires_at <= now() as expired
         from invites where accepted_at is null order by created_at desc`,
    ),
    getTimezone(),
  ]);
  const managers = users.rows
    .filter((u) => u.active && (u.roles.includes('manager') || u.roles.includes('exec')))
    .map((u) => ({ id: u.id, name: u.name }));

  return (
    <>
      <PageHeader
        title="People"
        description={`Invite people, set their roles and manager, and deactivate anyone who has left. ${emailConfigured() ? 'Each invite link is emailed to the person, and shown once for you to copy.' : 'Email sending is not configured, so no email is sent: copy each invite link and send it yourself.'}`}
      />
      <AdminTabs current="users" />

      <h2>Invite someone</h2>
      <InviteForm managers={managers} />

      <h2 className="section-title">Invites not yet accepted</h2>
      {invites.rows.length === 0 ? (
        <EmptyState title="No open invites" />
      ) : (
        <Table head={['Name', 'Email', 'Roles', 'Expires', '']}>
          {invites.rows.map((invite) => (
            <tr key={invite.id}>
              <td>{invite.name}</td>
              <td>{invite.email}</td>
              <td>{roleLabels(invite.roles)}</td>
              <td>{invite.expired ? <Badge tone="warn">Expired</Badge> : formatDate(invite.expires_at, zone)}</td>
              <td className="cell-actions">
                <form action={revokeInviteAction}>
                  <input type="hidden" name="id" value={invite.id} />
                  <Button variant="quiet" small>
                    Withdraw
                  </Button>
                </form>
              </td>
            </tr>
          ))}
        </Table>
      )}

      <h2 className="section-title">Everyone</h2>
      <Table head={['Name', 'Email', 'Roles', 'Manager', 'State', '']}>
        {users.rows.map((user) => (
          <tr key={user.id} data-email={user.email}>
            <td>
              <Link href={`/admin/users/${user.id}`}>{user.name}</Link>
              {user.id === exec.id ? <span className="muted"> (you)</span> : null}
            </td>
            <td>{user.email}</td>
            <td>
              {normaliseRoles(user.roles).map((role) => (
                <Badge key={role} tone={role === 'exec' ? 'accent' : 'neutral'}>
                  {ROLE_LABELS[role]}
                </Badge>
              ))}
            </td>
            <td>{user.manager_name ?? <span className="muted">None</span>}</td>
            <td>{user.active ? <Badge tone="good">Active</Badge> : <Badge tone="bad">Deactivated</Badge>}</td>
            <td className="cell-actions">
              <Link href={`/admin/users/${user.id}`} className="button button-quiet button-small">
                Edit
              </Link>
              {user.id === exec.id ? null : (
                <form action={setActiveAction}>
                  <input type="hidden" name="id" value={user.id} />
                  <input type="hidden" name="active" value={user.active ? 'false' : 'true'} />
                  <Button variant="quiet" small>
                    {user.active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </form>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
