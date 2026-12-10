import type { LiveStatus } from './types';

/*
 * Phase 1 status source. There is no wallet, chain, SDK, or backend in this build, so the live app
 * always reports `pending-integration`. P3 replaces this with a source that reads the chain.
 */
export function liveStatus(online: boolean): LiveStatus {
  const network = { name: 'Robinhood Chain testnet', chainId: 46630, confirmed: false };
  return online ? { kind: 'pending-integration', network } : { kind: 'offline', network };
}

export const isAddress = (s: string): boolean => /^0x[0-9a-fA-F]{40}$/.test(s.trim());
