/*
 * GET /api/v1/prices — ETH/USD spot price for the display-only USD totals (DR-69). The server asks a public price
 * API, so the visitor's browser never contacts it, and nothing about the visitor or a vault is sent. The value never
 * reaches signing, limits, or the contracts. Answers 503 when no price from the last ten minutes is known.
 */
import { apiError } from './api';

const SOURCE = 'https://api.coinbase.com/v2/prices/ETH-USD/spot';
const FRESH_MS = 60_000;
const MAX_AGE_MS = 600_000;

let last: { usd: number; at: number } | null = null;
let pending: Promise<void> | null = null;

async function refresh(get: typeof fetch, now: number) {
  const res = await get(SOURCE, { signal: AbortSignal.timeout(3000), cache: 'no-store', headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`price source answered ${res.status}`);
  const usd = Number(((await res.json()) as { data?: { amount?: string } }).data?.amount);
  if (!Number.isFinite(usd) || usd <= 0) throw new Error('price source sent no valid price');
  last = { usd, at: now };
}

export async function handlePrices(get: typeof fetch = fetch, now = Date.now()): Promise<Response> {
  if (!last || now - last.at > FRESH_MS) {
    pending ??= refresh(get, now)
      .catch((e) => console.error(`[api] price unavailable: ${e instanceof Error ? e.message : 'unknown error'}`))
      .finally(() => (pending = null));
    await pending;
  }
  if (!last || now - last.at > MAX_AGE_MS) return apiError(503, 'source_unavailable', 'No current price.');
  return Response.json(
    { data: { ethUsd: last.usd, observedAt: new Date(last.at).toISOString() } },
    { headers: { 'Cache-Control': 'public, max-age=30', 'X-Robots-Tag': 'noindex, nofollow' } },
  );
}

/** Test hook. */
export const resetPrices = () => (last = null);
