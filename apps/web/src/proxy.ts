import { createHash, randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { appCsp } from '@/config/csp';
import { BOOT_SCRIPT, LAUNCH_BAR } from '@/config/inlineScripts';
import { LIVE_ENABLED, LIVE_NETWORK } from '@/vault/chain';

const hashes = [BOOT_SCRIPT, LAUNCH_BAR].map((s) => `sha256-${createHash('sha256').update(s).digest('base64')}`);
const network = LIVE_ENABLED ? LIVE_NETWORK : null;

/* Strict Content-Security-Policy for the live app (config/csp.ts). Next.js reads the nonce from the request header. */
export function proxy(req: NextRequest) {
  const csp = appCsp({
    nonce: randomBytes(16).toString('base64'),
    hashes,
    rpcUrl: network?.rpcUrl,
    explorer: network?.explorerApi ? network.explorer : null,
    walletConnect: network !== null && !!(process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || '').trim(),
    dev: process.env.NODE_ENV === 'development',
  });
  const headers = new Headers(req.headers);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export const config = { matcher: ['/app', '/app/:path*'] };
