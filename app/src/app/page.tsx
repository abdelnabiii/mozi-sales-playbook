import { Card, CardGrid } from '@/components/Card';
import { PageHeader } from '@/components/PageHeader';
import { requireUser } from '@/lib/auth';
import { navFor } from '@/lib/nav';
import { roleLabels } from '@/lib/roles';

export const metadata = { title: 'Home' };

export default async function HomePage() {
  const user = await requireUser();
  // One card per section this user can open; sections not built yet are off in src/lib/nav.ts.
  const items = navFor(user).filter((item) => item.key !== 'home');
  return (
    <>
      <PageHeader title={`Hello, ${user.name}`} description={`You are signed in as: ${roleLabels(user.roles)}.`} />
      <CardGrid>
        {items.map((item) => (
          <Card key={item.key} title={item.label} href={item.href}>
            <p>{item.description}</p>
          </Card>
        ))}
      </CardGrid>
    </>
  );
}
