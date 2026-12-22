import { LiveProviders } from '@/components/live/LiveProviders';
import { LIVE_ENABLED } from '@/vault/chain';

/* Wallet providers wrap the live app only when this build has a live network (Testnet or Dev). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return LIVE_ENABLED ? <LiveProviders>{children}</LiveProviders> : <>{children}</>;
}
