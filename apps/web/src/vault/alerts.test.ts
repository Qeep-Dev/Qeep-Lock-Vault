import { describe, expect, it } from 'vitest';
import { baseline, isNewer, toNotice } from './alerts';
import type { ApiActivity } from './reads';

const VAULT = '0x' + 'aa'.repeat(20);
const TOKEN = '0x' + 'BB'.repeat(20);
const FROM = '0x' + 'cc'.repeat(20);
const ev = (event: string, args: Record<string, unknown>, over: Partial<ApiActivity> = {}): ApiActivity => ({
  kind: '',
  event,
  contract: VAULT,
  blockNumber: 10,
  blockTime: '2026-12-22T10:00:00.000Z',
  txHash: `0x${'01'.repeat(32)}`,
  logIndex: 2,
  args,
  ...over,
});

describe('toNotice', () => {
  it('raises a toast for ETH with a readable amount', () => {
    expect(toNotice(VAULT, ev('EthReceived', { from: FROM, amount: '1500000000000000' }), {})).toMatchObject({ kind: 'deposit', title: 'Deposit received', detail: '0.0015 ETH from 0xcccc…cccc', toast: true });
    expect(toNotice(VAULT, ev('EthReceived', { from: FROM, amount: '1' }), {})!.detail).toContain('<0.000001 ETH');
  });
  it('shows a listed token with its decimals, and never toasts an unlisted or zero-value one', () => {
    const t = ev('Transfer', { from: FROM, to: VAULT, value: '2500000' }, { contract: TOKEN });
    expect(toNotice(VAULT, t, { [TOKEN.toLowerCase()]: { symbol: 'USDX', decimals: 6 } })).toMatchObject({ detail: '2.5 USDX from 0xcccc…cccc', toast: true });
    expect(toNotice(VAULT, t, {})).toMatchObject({ title: 'Unlisted token received', toast: false });
    expect(toNotice(VAULT, ev('Transfer', { from: FROM, to: VAULT, value: '0' }, { contract: TOKEN }), {})).toBeNull();
  });
  it('links withdrawals to the request and skips internal events', () => {
    expect(toNotice(VAULT, ev('WithdrawRequested', { requestId: '3', asset: '0x' + '0'.repeat(40), to: FROM, amount: '500000000000000' }), {})).toMatchObject({ title: 'W-03 requested', view: 'withdrawals/3', toast: false });
    expect(toNotice(VAULT, ev('LeafUsed', { leafIndex: 1 }), {})).toBeNull();
  });
});

describe('baseline', () => {
  it('treats events before the session as old and later ones as new', () => {
    const old = ev('EthReceived', {}, { blockNumber: 5, blockTime: '2026-12-22T09:00:00.000Z' });
    const fresh = ev('EthReceived', {}, { blockNumber: 9, blockTime: '2026-12-22T11:00:00.000Z' });
    const b = baseline([fresh, old], Date.parse('2026-12-22T10:00:00.000Z'));
    expect(b).toEqual({ block: 5, logIndex: 2 });
    expect(isNewer({ block: 9, logIndex: 0 }, b)).toBe(true);
    expect(baseline([], 0)).toEqual({ block: -1, logIndex: -1 });
  });
});
