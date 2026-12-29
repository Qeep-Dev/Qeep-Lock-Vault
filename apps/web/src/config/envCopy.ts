/*
 * Copy that differs per environment (DESIGN_SYSTEM.md section 11). Demo keeps the prototype copy in the components.
 * Public copy never claims or promises an outside check of the code; scripts/check-claims.mjs enforces it.
 */
import { QEEP_ENV } from './env';

interface EnvCopy {
  appBanner: string;
  /** Last item of "QEEP is not". */
  notReleased: { b: string; text: string };
  roadmapLede: string;
  roadmapBeta: string;
  /** Roadmap step that carries the "Now" tag; the ones before it are done. */
  roadmapNow: 2 | 3;
  footer: string;
  /** Heading and first sentence of the architecture section, once the design is built. */
  tech: { title: string; lede: string };
}

const TECH = { title: 'How QEEP is built.', lede: 'The design, for readers who want the mechanics.' };

const COPY: Partial<Record<typeof QEEP_ENV, EnvCopy>> = {
  testnet: {
    appBanner: 'Testnet. Test assets only, no real value.',
    notReleased: { b: 'Finished.', text: 'This version runs on a testnet, with test assets that have no real value.' },
    roadmapLede: 'QEEP runs on Robinhood Chain testnet with test assets. A mainnet beta comes next.',
    roadmapBeta: 'QEEP on Robinhood Chain mainnet, with a limit on the ETH each vault can hold. Start with a small amount.',
    roadmapNow: 2,
    footer: 'QEEP on Robinhood Chain testnet, 2026. Test assets only, no real value. Built on Robinhood Chain. QEEP is not affiliated with Robinhood.',
    tech: TECH,
  },
  mainnet: {
    appBanner: 'Beta. Start with a small amount.',
    notReleased: { b: 'Finished.', text: 'This is a beta. New vaults have an ETH limit while it runs, so start with a small amount.' },
    roadmapLede: 'QEEP is in beta on Robinhood Chain. Start with a small amount.',
    roadmapBeta: 'QEEP on Robinhood Chain mainnet, with a limit on the ETH each vault can hold. Start with a small amount.',
    roadmapNow: 3,
    footer: 'QEEP beta on Robinhood Chain, 2026. Start with a small amount. Built on Robinhood Chain. QEEP is not affiliated with Robinhood.',
    tech: TECH,
  },
};

export const ENV_COPY: EnvCopy | null = COPY[QEEP_ENV] ?? null;
