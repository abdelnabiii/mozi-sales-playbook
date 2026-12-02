import Link from 'next/link';
import type { SessionUser } from '@/lib/auth';
import { navFor } from '@/lib/nav';
import { roleLabels } from '@/lib/roles';
import { activeMembership } from '@/lib/training-data';
import { logoutAction } from '@/app/login/actions';
import { NavLinks } from './NavLinks';

/** The left navigation: only the sections the user's roles allow. */
export async function Nav({ user }: { user: SessionUser }) {
  // Bootcamp is shown only to someone in a running cohort.
  const bootcamp = (await activeMembership(user.id)) !== null;
  const items = navFor(user, { bootcamp }).map(({ key, href, label }) => ({ key, href, label }));
  return (
    <nav className="nav" aria-label="Main">
      <Link href="/" className="nav-brand">
        Sales system
      </Link>
      <NavLinks items={items} />
      <div className="nav-user">
        <p className="nav-user-name">{user.name}</p>
        <p className="nav-user-roles">{roleLabels(user.roles)}</p>
        <Link href="/account" className="nav-account">
          Change password
        </Link>
        <form action={logoutAction}>
          <button type="submit" className="nav-signout">
            Sign out
          </button>
        </form>
      </div>
    </nav>
  );
}
