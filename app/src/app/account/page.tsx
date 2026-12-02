import { PageHeader } from '@/components/PageHeader';
import { PASSWORD_MIN_LENGTH, requireUser } from '@/lib/auth';
import { roleLabels } from '@/lib/roles';
import { AccountForm } from './AccountForm';

export const metadata = { title: 'Account' };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Account" description={`${user.name} · ${user.email} · ${roleLabels(user.roles)}`} />
      <h2>Change your password</h2>
      <p className="muted">If you have forgotten your password, ask top management for a one-time reset link.</p>
      <AccountForm email={user.email} minLength={PASSWORD_MIN_LENGTH} />
    </>
  );
}
