import type { Metadata } from 'next';
import { PageFrame } from '@/components/site/PageFrame';

export const metadata: Metadata = {
  title: 'Offline · QEEP',
  robots: { index: false, follow: false },
};

/* Served by the service worker when a page is requested without a connection (DESIGN_SYSTEM.md 14). */
export default function OfflinePage() {
  return (
    <PageFrame action={<a className="btn btn--line btn--sm" href="/">Back to website</a>}>
      <div className="banner banner--warn" role="status"><p>Offline.</p></div>
      <h1>You are offline</h1>
      <p className="page__lede">
        This page needs a connection. Nothing was sent, and no action can run until you are back online.
      </p>
      <a className="btn btn--line" href="/">Try again</a>
    </PageFrame>
  );
}
