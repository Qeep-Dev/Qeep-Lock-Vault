import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handlePrices, resetPrices } from './prices';

const ok = (amount: string) => vi.fn(async () => Response.json({ data: { amount, base: 'ETH', currency: 'USD' } })) as unknown as typeof fetch;
const T = Date.parse('2026-12-22T10:00:00Z');

describe('GET /api/v1/prices', () => {
  beforeEach(() => {
    resetPrices();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  it('returns the price and asks the source at most once a minute', async () => {
    const get = ok('1500.25');
    expect((await (await handlePrices(get, T)).json()).data.ethUsd).toBe(1500.25);
    await handlePrices(get, T + 30_000);
    expect(get).toHaveBeenCalledTimes(1);
    await handlePrices(get, T + 61_000);
    expect(get).toHaveBeenCalledTimes(2);
  });
  it('keeps the last price for ten minutes when the source fails, then answers 503', async () => {
    const down = vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch;
    expect((await handlePrices(down, T)).status).toBe(503);
    await handlePrices(ok('1500'), T);
    expect((await handlePrices(down, T + 300_000)).status).toBe(200);
    expect((await handlePrices(down, T + 601_000)).status).toBe(503);
  });
  it('rejects a price that is not a positive number', async () => {
    expect((await handlePrices(ok('0'), T)).status).toBe(503);
    expect((await handlePrices(ok('abc'), T)).status).toBe(503);
  });
});
