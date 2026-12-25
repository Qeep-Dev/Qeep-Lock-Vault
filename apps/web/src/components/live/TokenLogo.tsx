'use client';

import { useEffect, useState } from 'react';
import { zeroAddress, type Address } from 'viem';
import { LIVE_NETWORK } from '@/vault/chain';

/*
 * Token logo. Logos are chosen by chain and contract address, never by symbol or name: anyone can deploy a token
 * called "TSLA", and a real logo next to it would make the copy look genuine.
 *   1. ETH and the known contracts below, bundled with the app;
 *   2. otherwise the icon the block explorer lists for that address, where its API answers browsers (not on 4663);
 *   3. otherwise the first letters of the symbol.
 * Sources for 46630: WETH from docs.robinhood.com/chain/protocol-contracts. The four stock tokens are the ones minted
 * by the testnet faucet (one deployer, 0x2DD5…e5Da); the docs do not list testnet stock token addresses.
 * Sources for 4663 (December 25, 2026): WETH from docs.robinhood.com/chain/contracts, the stock tokens from the
 * issuer's list at api.robinhood.com/rhj/assets.
 * Company marks: Simple Icons (CC0 files; the trademarks belong to their owners).
 */
interface Mark {
  path: string;
  bg: string;
  fg: string;
}

const TSLA: Mark = { bg: '#fff', fg: '#CC0000', path: 'M12 5.362l2.475-3.026s4.245.09 8.471 2.054c-1.082 1.636-3.231 2.438-3.231 2.438-.146-1.439-1.154-1.79-4.354-1.79L12 24 8.619 5.034c-3.18 0-4.188.354-4.335 1.792 0 0-2.146-.795-3.229-2.43C5.28 2.431 9.525 2.34 9.525 2.34L12 5.362l-.004.002H12v-.002zm0-3.899c3.415-.03 7.326.528 11.328 2.28.535-.968.672-1.395.672-1.395C19.625.612 15.528.015 12 0 8.472.015 4.375.61 0 2.349c0 0 .195.525.672 1.396C4.674 1.989 8.585 1.435 12 1.46v.003z' };
const AMD: Mark = { bg: '#fff', fg: '#000', path: 'M18.324 9.137l1.559 1.56h2.556v2.557L24 14.814V9.137zM2 9.52l-2 4.96h1.309l.37-.982H3.9l.408.982h1.338L3.432 9.52zm4.209 0v4.955h1.238v-3.092l1.338 1.562h.188l1.338-1.556v3.091h1.238V9.52H10.47l-1.592 1.845L7.287 9.52zm6.283 0v4.96h2.057c1.979 0 2.88-1.046 2.88-2.472 0-1.36-.937-2.488-2.747-2.488zm1.237.91h.792c1.17 0 1.63.711 1.63 1.57 0 .728-.372 1.572-1.616 1.572h-.806zm-10.985.273l.791 1.932H2.008zm17.137.307l-1.604 1.603v2.25h2.246l1.604-1.607h-2.246z' };
const NFLX: Mark = { bg: '#000', fg: '#E50914', path: 'm5.398 0 8.348 23.602c2.346.059 4.856.398 4.856.398L10.113 0H5.398zm8.489 0v9.172l4.715 13.33V0h-4.715zM5.398 1.5V24c1.873-.225 2.81-.312 4.715-.398V14.83L5.398 1.5z' };
const PLTR: Mark = { bg: '#fff', fg: '#101113', path: 'M20.147 18L12 21.178 3.853 18 2.5 20.343 12 24l9.5-3.657L20.147 18zM12 0a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zm0 16.078a6.568 6.568 0 1 1 0-13.136 6.568 6.568 0 0 1 0 13.136z' };

const MARKS: Record<string, Mark | 'weth'> = {
  '46630:0x7943e237c7f95da44e0301572d358911207852fa': 'weth',
  '46630:0xc9f9c86933092bbbfff3ccb4b105a4a94bf3bd4e': TSLA,
  '46630:0x71178bac73cbeb415514eb542a8995b82669778d': AMD,
  '46630:0x3b8262a63d25f0477c4dde23f83cfe22cb768c93': NFLX,
  '46630:0x1fbe1a0e43594b3455993b5de5fd0a7a266298d0': PLTR,
  '4663:0x0bd7d308f8e1639fab988df18a8011f41eacad73': 'weth',
  '4663:0x322f0929c4625ed5bad873c95208d54e1c003b2d': TSLA,
  '4663:0x86923f96303d656e4aa86d9d42d1e57ad2023fdc': AMD,
  '4663:0xe0444ef8bf4ed74f74fd73686e2ddf4c1c5591e8': NFLX,
  '4663:0x894e1ec2d74ffe5aef8dc8a9e84686accb964f2a': PLTR,
};

function EthMark({ wrapped = false }: { wrapped?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" data-logo={wrapped ? 'weth' : 'eth'}>
      <circle cx="16" cy="16" r="16" fill={wrapped ? '#EC1C79' : '#627EEA'} />
      <g fill="#fff">
        <path d="M16.5 4v8.87l7.5 3.35z" fillOpacity=".6" />
        <path d="M16.5 4 9 16.22l7.5-3.35z" />
        <path d="M16.5 21.97V28L24 17.62z" fillOpacity=".6" />
        <path d="M16.5 28v-6.03L9 17.62z" />
        <path d="m16.5 20.57 7.5-4.35-7.5-3.35z" fillOpacity=".2" />
        <path d="m9 16.22 7.5 4.35v-7.7z" fillOpacity=".6" />
      </g>
    </svg>
  );
}

const icons = new Map<string, Promise<string | null>>();
function explorerIcon(asset: Address): Promise<string | null> {
  const base = LIVE_NETWORK?.explorerApi ? LIVE_NETWORK.explorer : null;
  if (!base) return Promise.resolve(null);
  const k = asset.toLowerCase();
  if (!icons.has(k))
    icons.set(
      k,
      fetch(`${base}/api/v2/tokens/${asset}`, { referrerPolicy: 'no-referrer' })
        .then((r) => (r.ok ? r.json() : null))
        .then((t: { icon_url?: unknown } | null) => (typeof t?.icon_url === 'string' && t.icon_url.startsWith('https://') ? t.icon_url : null))
        .catch(() => null),
    );
  return icons.get(k)!;
}

export function TokenLogo({ asset, symbol }: { asset: Address; symbol: string }) {
  const eth = asset === zeroAddress;
  const mark = MARKS[`${LIVE_NETWORK?.chain.id}:${asset.toLowerCase()}`];
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    if (eth || mark) return;
    let live = true;
    void explorerIcon(asset).then((u) => live && setIcon(u));
    return () => {
      live = false;
    };
  }, [asset, eth, mark]);
  if (eth || mark === 'weth')
    return (
      <span className="tlogo" aria-hidden="true">
        <EthMark wrapped={!eth} />
      </span>
    );
  if (mark)
    return (
      <span className="tlogo tlogo--mark" style={{ background: mark.bg, color: mark.fg }} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d={mark.path} />
        </svg>
      </span>
    );
  if (icon)
    return (
      <span className="tlogo" aria-hidden="true">
        {/* Remote icon from the explorer's token list; falls back to the letters when it does not load. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={icon} alt="" width={42} height={42} referrerPolicy="no-referrer" onError={() => setIcon(null)} />
      </span>
    );
  return (
    <span className="asset__mark asset__mark--erc" aria-hidden="true">
      {symbol.slice(0, 4)}
    </span>
  );
}
