import { hashToken, PASSWORD_MIN_LENGTH } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { ResetForm } from './ResetForm';

export const metadata = { title: 'Set a new password' };

// Public page: the token in the address is the credential.
export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found =
    token.length >= 20 && token.length <= 200
      ? await queryOne<{ email: string }>(
          `select u.email from reset_tokens t join users u on u.id = t.user_id
            where t.token_hash = $1 and t.used_at is null and t.expires_at > now() and u.active`,
          [hashToken(token)],
        )
      : null;

  if (!found) {
    return (
      <>
        <h1>This reset link is not valid</h1>
        <p className="muted">It may have been used already, replaced or expired. Ask top management for a new one.</p>
      </>
    );
  }
  return (
    <>
      <h1>Set a new password</h1>
      <p className="muted">Choose a new password. You will be signed in straight away, and this link will stop working.</p>
      <ResetForm token={token} email={found.email} minLength={PASSWORD_MIN_LENGTH} />
    </>
  );
}
