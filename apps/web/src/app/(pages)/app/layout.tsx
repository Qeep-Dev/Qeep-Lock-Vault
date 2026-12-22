import { LiveProviders } from '@/components/live/LiveProviders';
import { Splash } from '@/components/live/Splash';
import { LIVE_ENABLED } from '@/vault/chain';

/* The system status bar takes the launch screen's color; Splash.tsx restores it. */
const LAUNCH_BAR = "if(document.documentElement.dataset.splash)document.querySelectorAll('meta[name=theme-color]').forEach(function(m){m.content='#101D32'})";

/* Wallet providers wrap the live app only when this build has a live network (Testnet or Dev). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return LIVE_ENABLED ? (
    <>
      <Splash />
      <script dangerouslySetInnerHTML={{ __html: LAUNCH_BAR }} />
      <LiveProviders>{children}</LiveProviders>
    </>
  ) : <>{children}</>;
}
