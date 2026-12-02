import Link from 'next/link';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <div className="status-page">
      <p className="status-code">404</p>
      <h1>Page not found</h1>
      <p className="muted">The address may be wrong, or the page may have moved.</p>
      <p>
        <Link href="/">Back to home</Link>
      </p>
    </div>
  );
}
