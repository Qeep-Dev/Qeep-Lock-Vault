import { describe, expect, it } from 'vitest';
import { ethRoom, logRanges } from './reads';

describe('logRanges', () => {
  it('covers every block once and never exceeds the limit', () => {
    expect(logRanges(5n, 5n, 10n)).toEqual([{ fromBlock: 5n, toBlock: 5n }]);
    expect(logRanges(0n, 25n, 10n)).toEqual([
      { fromBlock: 0n, toBlock: 9n },
      { fromBlock: 10n, toBlock: 19n },
      { fromBlock: 20n, toBlock: 25n },
    ]);
    expect(logRanges(6n, 5n, 10n)).toEqual([]);
    // One year of 118 ms blocks stays a small number of requests.
    expect(logRanges(0n, 267_000_000n)).toHaveLength(30);
  });
});

describe('ethRoom', () => {
  it('follows QVault.receive()', () => {
    const cap = 5n * 10n ** 17n;
    expect(ethRoom(4n * 10n ** 17n, cap, 100n, 99n)).toBe(10n ** 17n);
    expect(ethRoom(cap, cap, 100n, 99n)).toBe(0n);
    expect(ethRoom(cap + 1n, cap, 100n, 99n)).toBe(0n);
    expect(ethRoom(0n, cap, 100n, 100n)).toBeNull();
    expect(ethRoom(0n, 0n, 0n, 1n)).toBeNull(); // a vault without a limit
  });
});
