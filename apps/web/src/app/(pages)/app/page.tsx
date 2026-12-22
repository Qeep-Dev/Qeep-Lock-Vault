import type { Metadata, Viewport } from 'next';
import { AppEntry } from '@/components/live/AppEntry';
import { LiveHome } from '@/components/live/LiveHome';
import { LiveShell } from '@/components/live/LiveShell';
import { PageFrame } from '@/components/site/PageFrame';
import { QEEP_ENV } from '@/config/env';
import { LIVE_ENABLED } from '@/vault/chain';

export const metadata: Metadata = {
  title: 'QEEP app',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: '#F0EBDF' };

export default function AppPage() {
  return (
    LIVE_ENABLED ? (
      <LiveShell view="vaults">
        <LiveHome />
      </LiveShell>
    ) : (
      <PageFrame>
        <AppEntry showStates={QEEP_ENV !== 'mainnet'} />
      </PageFrame>
    )
  );
}
