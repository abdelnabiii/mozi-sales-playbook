import { notFound } from 'next/navigation';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { setupEmail } from './actions';
import { SetupForm } from './SetupForm';

export const metadata = { title: 'First-time setup' };
export const dynamic = 'force-dynamic';

// Public page, available only while there are no users and SETUP_EMAIL is set.
export default async function SetupPage() {
  const allowed = await setupEmail();
  const row = await queryOne<{ n: string }>('select count(*)::text as n from users');
  if (!allowed || !row || row.n !== '0') notFound();
  return (
    <>
      <h1>First-time setup</h1>
      <p className="muted">
        Create the first top-management account. Use the email address this system was set up for. This page stops
        working as soon as the account exists; everyone else joins by invite.
      </p>
      <SetupForm minLength={PASSWORD_MIN_LENGTH} />
    </>
  );
}
