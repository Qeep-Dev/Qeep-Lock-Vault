import { existsSync, readFileSync } from 'node:fs';
import type { NextConfig } from 'next';
import { staticCsp } from './src/config/csp';
import { resolveDeployment } from './src/config/deployment';

const noindex = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];
const indexable = process.env.NEXT_PUBLIC_ALLOW_INDEXING === 'true' && /^https:\/\//.test(process.env.NEXT_PUBLIC_SITE_URL || '');

/** Factory of this build's network. Stops the build when testnet and mainnet values are mixed. */
const deployment = resolveDeployment(process.env, (id) => {
  const file = new URL(`../../deployments/${id}.json`, import.meta.url);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
});

const nextConfig: NextConfig = {
  env: { QEEP_DEPLOYMENT: JSON.stringify(deployment) },
  // A second output directory lets the indexable production configuration be built and checked side by side.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  poweredByHeader: false,
  // Workspace packages ship TypeScript source (services/db).
  transpilePackages: ['@qeep/db'],
  async headers() {
    return [
      // The demo vault, the app, and the offline page are never indexed (AC-33).
      { source: '/demo/:path*', headers: noindex },
      { source: '/demo', headers: noindex },
      { source: '/app/:path*', headers: noindex },
      { source: '/app', headers: noindex },
      { source: '/offline', headers: noindex },
      // The read API is never indexed (ARCHITECTURE.md section 13).
      { source: '/api/:path*', headers: noindex },
      // Non-production deployments are not indexed at all.
      ...(indexable ? [] : [{ source: '/:path*', headers: noindex }]),
      // Every path except /app/*, which gets a stricter per-request policy from src/proxy.ts (AC-44).
      {
        source: '/:path((?!app(?:/|$)).*)',
        headers: [{ key: 'Content-Security-Policy', value: staticCsp(process.env.NODE_ENV === 'development') }],
      },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] },
      {
        source: '/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default nextConfig;
