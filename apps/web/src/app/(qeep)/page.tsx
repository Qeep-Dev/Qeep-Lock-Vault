import type { Metadata } from 'next';
import { SITE_URL } from '@/config/env';

/* The landing markup lives in the (qeep) layout so it can share one document with the demo vault. */
export const metadata: Metadata = {
  alternates: SITE_URL ? { canonical: '/' } : undefined,
};

export default function LandingPage() {
  return null;
}
