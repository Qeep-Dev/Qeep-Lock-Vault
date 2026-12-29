import type { Metadata } from 'next';
import { OPEN_GRAPH, SITE_URL } from '@/config/env';

/* The landing markup lives in the (qeep) layout so it can share one document with the demo vault. */
export const metadata: Metadata = {
  alternates: SITE_URL ? { canonical: '/' } : undefined,
  openGraph: { ...OPEN_GRAPH, url: '/' },
};

export default function LandingPage() {
  return null;
}
