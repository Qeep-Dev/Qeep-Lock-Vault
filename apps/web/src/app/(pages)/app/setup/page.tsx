import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Setup } from '@/components/live/Setup';
import { PageFrame } from '@/components/site/PageFrame';
import { LIVE_ENABLED } from '@/vault/chain';

export const metadata: Metadata = { title: 'Create a vault · QEEP', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#F0EBDF' };

export default function SetupPage() {
  if (!LIVE_ENABLED) notFound();
  return (
    <PageFrame action={<a className="btn btn--line btn--sm" href="/app">Back to app</a>}>
      <Suspense>
        <Setup />
      </Suspense>
    </PageFrame>
  );
}
