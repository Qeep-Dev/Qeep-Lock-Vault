/*
 * Environment configuration for the web app (ARCHITECTURE.md section 12, DESIGN_SYSTEM.md section 11).
 * Copy that differs per environment lives in envCopy.ts.
 */

export type QeepEnv = 'dev' | 'demo' | 'testnet' | 'mainnet';

const ENVS: QeepEnv[] = ['dev', 'demo', 'testnet', 'mainnet'];
const raw = process.env.NEXT_PUBLIC_QEEP_ENV;

export const QEEP_ENV: QeepEnv = ENVS.includes(raw as QeepEnv) ? (raw as QeepEnv) : 'demo';

/** Production origin, without a trailing slash. Unset until the domain is decided (DR-48). */
export const SITE_URL: string | null = (() => {
  const v = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^\s/]+$/.test(v) || /^http:\/\/localhost(:\d+)?$/.test(v) ? v : null;
})();

/**
 * Search indexing is opt-in. Only a production deployment with a confirmed domain sets both values.
 * Personal, preview, demo, and test deployments stay out of search results by default (AC-33).
 */
export const INDEXABLE: boolean = process.env.NEXT_PUBLIC_ALLOW_INDEXING === 'true' && SITE_URL !== null && SITE_URL.startsWith('https://');

/** DR-11 (accepted for P1, reversible): Launch App opens the demo in Demo builds and the live entry elsewhere. */
export const LAUNCH_HREF: string = QEEP_ENV === 'demo' ? '/demo/overview' : '/app';

/** Base URL for metadata. Falls back to localhost so relative OG URLs resolve during local builds. */
export const METADATA_BASE = new URL(SITE_URL ?? 'http://localhost:3000');

export const SITE_TITLE = 'QEEP · Qeep it. Even from quantum.';
/** Approved prototype copy (qeep-v2x1.html, meta description), valid for the Demo environment. */
export const SITE_DESCRIPTION =
  QEEP_ENV === 'testnet'
    ? 'QEEP is a personal vault with hash-based authorization and a withdrawal delay you control. Running on Robinhood Chain testnet with test assets only.'
    : QEEP_ENV === 'mainnet'
      ? 'QEEP is a personal vault with hash-based authorization and a withdrawal delay you control. In beta on Robinhood Chain: start with a small amount.'
      : 'QEEP is a personal vault with hash-based authorization and a withdrawal delay you control. Design prototype with fictional data.';

/** Share card fields of every page. A page's own `openGraph` replaces the layout's, image included, so pages spread this. */
export const OPEN_GRAPH = {
  type: 'website',
  siteName: 'QEEP',
  images: { url: '/opengraph-image', width: 1200, height: 630, alt: 'QEEP: Qeep it. Even from quantum. A navy padlock shaped like the letter Q.' },
} as const;
