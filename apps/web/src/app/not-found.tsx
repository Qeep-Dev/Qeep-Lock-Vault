import type { Metadata } from 'next';
import { connection } from 'next/server';
import { QLOCK_INNER } from '@/brand/qlock';
import { PageFrame } from '@/components/site/PageFrame';
import { LAUNCH_HREF, QEEP_ENV } from '@/config/env';

export const metadata: Metadata = { title: 'Page not found · QEEP', robots: { index: false, follow: false } };

/* Every unknown address, inside and outside the live app. The mascot stands in for the zero and is never altered. */
export default async function NotFound() {
  // Rendered per request: under /app the Content-Security-Policy needs its nonce on every script (proxy.ts).
  await connection();
  return (
    <PageFrame>
      <div className="nf">
        <p className="nf__code" aria-hidden="true">
          4<svg viewBox="-104 -168 208 272" dangerouslySetInnerHTML={{ __html: QLOCK_INNER }} />4
        </p>
        <h1>This page does not exist</h1>
        <p className="page__lede">The link is wrong or the page has moved. This has no effect on your vault or your funds.</p>
        <div className="formfoot">
          <a className="btn btn--navy" href={LAUNCH_HREF}>
            {QEEP_ENV === 'demo' ? 'Open the demo vault' : 'Open the QEEP app'}
          </a>
          <a className="btn btn--quiet" href="/">
            Back to website
          </a>
        </div>
      </div>
    </PageFrame>
  );
}
