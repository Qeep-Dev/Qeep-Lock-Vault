import type { Metadata, Viewport } from 'next';
import { AppEntry } from '@/components/live/AppEntry';
import { PageFrame } from '@/components/site/PageFrame';
import { QEEP_ENV } from '@/config/env';

export const metadata: Metadata = {
  title: 'QEEP app',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: '#F0EBDF' };

export default function AppPage() {
  return (
    <PageFrame action={<a className="btn btn--line btn--sm" href="/">Back to website</a>}>
      <AppEntry showStates={QEEP_ENV !== 'mainnet'} />
    </PageFrame>
  );
}
