import { describe, expect, it } from 'vitest';
import { zeroAddress, type Address } from 'viem';
import { totalUsd, usdText } from './usd';

const b = (asset: string, amount: bigint, symbol = 'ETH', decimals = 18) => ({ asset: asset as Address, amount, symbol, decimals });
const WETH = '0x7943e237c7F95DA44E0301572D358911207852Fa';

describe('USD totals', () => {
  it('adds ETH and the official WETH, and never prices a token by its symbol', () => {
    const fake = b('0x' + 'ab'.repeat(20), 10n ** 24n);
    expect(totalUsd(46630, [b(zeroAddress, 10n ** 18n), b(WETH, 5n * 10n ** 17n, 'WETH'), fake], 2000)).toEqual({ usd: 3000, unpriced: 1 });
    expect(totalUsd(31337, [b(WETH, 10n ** 18n, 'WETH')], 2000)).toEqual({ usd: 0, unpriced: 1 });
  });
  it('ignores empty unpriced assets and formats small values', () => {
    expect(totalUsd(46630, [b('0x' + 'ab'.repeat(20), 0n)], 2000)).toEqual({ usd: 0, unpriced: 0 });
    expect([usdText(0), usdText(0.004), usdText(6.6195), usdText(12345.6)]).toEqual(['$0.00', '<$0.01', '$6.62', '$12,345.60']);
  });
});
