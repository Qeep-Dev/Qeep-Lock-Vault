import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { Restore } from '@/components/live/Restore';
import { LiveShell } from '@/components/live/LiveShell';
import { LIVE_ENABLED } from '@/vault/chain';

export const metadata: Metadata = { title: 'Restore a Q-Key · QEEP', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#F0EBDF' };

export default function RestorePage() {
  if (!LIVE_ENABLED) notFound();
  return (
    <LiveShell view="restore">
      <Restore />
    </LiveShell>
  );
}
