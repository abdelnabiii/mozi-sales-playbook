import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth';

export default async function AdminPage() {
  await requireRole('exec');
  redirect('/admin/users');
}
