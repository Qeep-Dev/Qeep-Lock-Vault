import { connection } from 'next/server';
import { LiveProviders } from '@/components/live/LiveProviders';
import { Splash } from '@/components/live/Splash';
import { LAUNCH_BAR } from '@/config/inlineScripts';
import { LIVE_ENABLED } from '@/vault/chain';

/* Wallet providers wrap the live app only when this build has a live network (Mainnet, Testnet, or Dev). */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Rendered per request: the Content-Security-Policy nonce (proxy.ts) cannot be part of a prerendered page.
  await connection();
  return LIVE_ENABLED ? (
    <>
      <Splash />
      <script dangerouslySetInnerHTML={{ __html: LAUNCH_BAR }} />
      <LiveProviders>{children}</LiveProviders>
    </>
  ) : <>{children}</>;
}
