import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Nav } from '@/components/Nav';
import { getUser } from '@/lib/auth';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Sales system', template: '%s | Sales system' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// The layout only decides whether to draw the navigation. It is not an access
// check: each page calls requireUser() or requireRole() itself.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getUser();
  return (
    <html lang="en-GB">
      <body>
        {user ? (
          <div className="shell">
            <Nav user={user} />
            <main className="main">{children}</main>
          </div>
        ) : (
          <main className="bare">
            <div className="bare-box">
              <p className="bare-brand">Sales system</p>
              {children}
            </div>
          </main>
        )}
      </body>
    </html>
  );
}
