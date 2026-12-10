/*
 * Demo fixtures, ported from qeep-v2x1.html. Every value here is fictional.
 * Live adapters (P3) must never import this module: see src/vault/.
 */

/** Deterministic pseudo-random generator for fictional hex strings. These are not real addresses or keys. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hex(seed: number, len: number, head = '', tail = ''): string {
  const r = rng(seed), H = '0123456789abcdef';
  let s = '';
  for (let i = 0; i < len - head.length - tail.length; i++) {
    let c = H[Math.floor(r() * 16)];
    if (r() > 0.62) c = c.toUpperCase();
    s += c;
  }
  return '0x' + head + s + tail;
}

export const ADDR = {
  vault: hex(11, 40, '51Ae', '03F7'), dest1: hex(12, 40, '7a3F', 'c21E'), dest2: hex(13, 40, '3B90', '44aC'),
  backup: hex(14, 40, '5cD2', '9F04'), backup2: hex(15, 40, '8Ab3', '60Ef'), cancel: hex(16, 40, 'C4e1', '77aB'),
  tk: [hex(17, 40, '91B4', '7dA0'), hex(18, 40, '2Fd8', 'b3C6'), hex(19, 40, 'E07a', '15d9'), hex(20, 40, '6b2C', 'A481')],
} as const;

export type DripId = '1h' | '24h' | '3d' | '7d';
export interface Drip { id: DripId; label: string; adj: string; hours: number; demo: number }

/** UI presets (DR-12). `demo` is the accelerated duration in seconds used by the simulation. */
export const DRIPS: Drip[] = [
  { id: '1h', label: '1 hour', adj: '1-hour', hours: 1, demo: 15 },
  { id: '24h', label: '24 hours', adj: '24-hour', hours: 24, demo: 30 },
  { id: '3d', label: '3 days', adj: '3-day', hours: 72, demo: 45 },
  { id: '7d', label: '7 days', adj: '7-day', hours: 168, demo: 60 },
];
export const dripOf = (id: string): Drip => DRIPS.find((d) => d.id === id) as Drip;
export const dripIdx = (id: string): number => DRIPS.findIndex((d) => d.id === id);
export const MAX_DELAY = DRIPS[3];
export const TK_EXT = { label: '8 hours', demo: 10 };
export const MAX_TK = 3;
export const CHAIN = 'Robinhood Chain testnet, ID 46630';

export type Sym = 'ETH' | 'EXM' | 'ACME';
export interface AssetInfo { sym: Sym; name: string; kind: string; cls: string; chips: number[] }
export const ASSETS: Record<Sym, AssetInfo> = {
  ETH: { sym: 'ETH', name: 'Ether', kind: 'Native asset', cls: '', chips: [50, 100, 200] },
  EXM: { sym: 'EXM', name: 'Example Token', kind: 'Example ERC-20', cls: ' asset__mark--erc', chips: [10000, 50000, 100000] },
  ACME: { sym: 'ACME', name: 'Acme Corp', kind: 'Fictional Stock Token', cls: ' asset__mark--stock', chips: [100, 500, 1000] },
};
export const SYMS = Object.keys(ASSETS) as Sym[];
export const PRESET = { asset: 'ETH' as Sym, amount: 50 };

export const VIEWS = ['overview', 'deposit', 'withdrawals', 'security', 'setup'] as const;
export type View = (typeof VIEWS)[number];
export const TITLES: Record<View, string> = {
  overview: 'Overview', deposit: 'Deposit', withdrawals: 'Withdrawals', security: 'Security', setup: 'Create demo vault',
};
export const isView = (v: string): v is View => (VIEWS as readonly string[]).includes(v);
