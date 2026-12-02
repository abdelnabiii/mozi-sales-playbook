import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // forbidden() and forbidden.tsx give role failures a real 403 response.
  experimental: {
    authInterrupts: true,
  },
  // The playbook chapters are read from disk at request time, so they must be
  // shipped with every server function on Vercel.
  outputFileTracingIncludes: {
    '/**/*': ['./content/*.md'],
  },
  poweredByHeader: false,
};

export default nextConfig;
