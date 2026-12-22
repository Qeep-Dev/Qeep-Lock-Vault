import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Setup } from '@/components/live/Setup';
import { Loader } from '@/components/live/Loader';
import { LiveShell } from '@/components/live/LiveShell';
import { LIVE_ENABLED } from '@/vault/chain';

export const metadata: Metadata = { title: 'Create a vault · QEEP', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#F0EBDF' };

export default function SetupPage() {
  if (!LIVE_ENABLED) notFound();
  return (
    <LiveShell view="setup">
      <Suspense fallback={<Loader title="Getting setup ready" />}>
        <Setup />
      </Suspense>
    </LiveShell>
  );
}
