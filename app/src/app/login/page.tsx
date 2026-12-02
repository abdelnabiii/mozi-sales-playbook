import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (await getUser()) redirect('/');
  return (
    <>
      <h1>Sign in</h1>
      <LoginForm />
      <p className="field-hint" style={{ marginTop: '1.25rem' }}>
        There is no sign-up. Top management sends each person an invite link.
      </p>
    </>
  );
}
