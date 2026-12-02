import { hashToken, PASSWORD_MIN_LENGTH } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { roleLabels } from '@/lib/roles';
import { AcceptForm } from './AcceptForm';

export const metadata = { title: 'Accept your invite' };

// Public page: the token in the address is the credential.
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite =
    token.length >= 20 && token.length <= 200
      ? await queryOne<{ email: string; name: string; roles: string[] }>(
          `select email, name, roles from invites
            where token_hash = $1 and accepted_at is null and expires_at > now()`,
          [hashToken(token)],
        )
      : null;

  if (!invite) {
    return (
      <>
        <h1>This invite link is not valid</h1>
        <p className="muted">It may have been used already, replaced or expired. Ask top management for a new one.</p>
      </>
    );
  }
  return (
    <>
      <h1>Set up your account</h1>
      <p className="muted">
        You have been invited as: {roleLabels(invite.roles)}. Confirm your name and choose a password.
      </p>
      <AcceptForm token={token} email={invite.email} name={invite.name} minLength={PASSWORD_MIN_LENGTH} />
    </>
  );
}
