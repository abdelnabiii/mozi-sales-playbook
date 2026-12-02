import Link from 'next/link';

export const metadata = { title: 'No access' };

// Rendered with a 403 status whenever requireRole() or a page calls forbidden().
export default function Forbidden() {
  return (
    <div className="status-page">
      <p className="status-code">403</p>
      <h1>You do not have access to this page</h1>
      <p className="muted">Your role does not include it. If you think it should, ask top management to check your roles.</p>
      <p>
        <Link href="/">Back to home</Link>
      </p>
    </div>
  );
}
