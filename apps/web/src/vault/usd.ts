/*
 * Display-only USD totals (DR-69). Assets are priced by address, never by symbol, because anyone can deploy a token
 * called ETH. Only ETH and the chain's official WETH have a price; everything else is reported as unpriced.
 */
import { formatUnits, zeroAddress } from 'viem';
import type { AssetBalance } from './reads';

const ETH_LIKE = new Set(['46630:0x7943e237c7f95da44e0301572d358911207852fa', '4663:0x0bd7d308f8e1639fab988df18a8011f41eacad73']);

export function isPriced(chainId: number, asset: string): boolean {
  return asset === zeroAddress || ETH_LIKE.has(`${chainId}:${asset.toLowerCase()}`);
}

export function usdValue(chainId: number, b: Pick<AssetBalance, 'asset' | 'amount' | 'decimals'>, ethUsd: number): number | null {
  return isPriced(chainId, b.asset) ? Number(formatUnits(b.amount, b.decimals)) * ethUsd : null;
}

/** Sum of the priced assets, and how many held assets have no price. */
export function totalUsd(chainId: number, balances: readonly AssetBalance[], ethUsd: number): { usd: number; unpriced: number } {
  let usd = 0;
  let unpriced = 0;
  for (const b of balances) {
    const v = usdValue(chainId, b, ethUsd);
    if (v !== null) usd += v;
    else if (b.amount > 0n) unpriced++;
  }
  return { usd, unpriced };
}

export function usdText(v: number): string {
  if (v > 0 && v < 0.01) return '<$0.01';
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
