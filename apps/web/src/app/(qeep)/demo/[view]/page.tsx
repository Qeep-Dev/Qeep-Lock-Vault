import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { TITLES, VIEWS, isView } from '@/demo/fixtures';

/* The demo vault shell lives in the (qeep) layout; this route only names the view (USER_FLOWS.md 2.1). */
export const dynamicParams = false;
export function generateStaticParams() {
  return VIEWS.map((view) => ({ view }));
}

export const viewport: Viewport = { themeColor: '#F0EBDF' };

export async function generateMetadata({ params }: { params: Promise<{ view: string }> }): Promise<Metadata> {
  const { view } = await params;
  return {
    title: isView(view) ? TITLES[view] + ' · QEEP demo vault' : 'QEEP demo vault',
    robots: { index: false, follow: false },
  };
}

export default async function DemoViewPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  if (!isView(view)) notFound();
  return (
    <noscript>
      <p className="note note--warn" style={{ margin: 24 }}>
        The demo vault runs in your browser and needs JavaScript. The rest of the website works without it.
      </p>
    </noscript>
  );
}
