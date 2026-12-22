import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { Restore } from '@/components/live/Restore';
import { PageFrame } from '@/components/site/PageFrame';
import { LIVE_ENABLED } from '@/vault/chain';

export const metadata: Metadata = { title: 'Restore a Q-Key · QEEP', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#F0EBDF' };

export default function RestorePage() {
  if (!LIVE_ENABLED) notFound();
  return (
    <PageFrame action={<a className="btn btn--line btn--sm" href="/app">Back to app</a>}>
      <Restore />
    </PageFrame>
  );
}
