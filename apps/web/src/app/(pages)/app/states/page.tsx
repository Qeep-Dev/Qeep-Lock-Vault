import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { LiveStates } from '@/components/live/LiveStates';
import { PageFrame } from '@/components/site/PageFrame';
import { QEEP_ENV } from '@/config/env';

export const metadata: Metadata = {
  title: 'Live UI states (simulated) · QEEP',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: '#F0EBDF' };

/* Engineering preview of the live UI states. Not built into Mainnet deployments. */
export default function StatesPage() {
  if (QEEP_ENV === 'mainnet') notFound();
  return (
    <PageFrame action={<a className="btn btn--line btn--sm" href="/app">Back to app</a>}>
      <header className="view__head" style={{ marginBottom: 20 }}>
        <h1 id="viewTitle" tabIndex={-1}>Live UI states</h1>
        <p>How the live app will present network, data, signing, and role states. Simulated with example data.</p>
      </header>
      <LiveStates />
    </PageFrame>
  );
}
