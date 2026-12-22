import { describe, expect, it } from 'vitest';
import { baseline, isNewer, requestsIn, toNotice } from './alerts';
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
    expect(toNotice(VAULT, ev('EthReceived', { from: FROM, amount: '1500000000000000' }), {})).toMatchObject({ kind: 'deposit', tone: 'ok', title: 'Deposit received', detail: '0.0015 ETH from 0xcccc…cccc', toast: true });
    expect(toNotice(VAULT, ev('EthReceived', { from: FROM, amount: '1' }), {})!.detail).toContain('<0.000001 ETH');
  });
  it('shows a listed token with its decimals, and never toasts an unlisted or zero-value one', () => {
    const t = ev('Transfer', { from: FROM, to: VAULT, value: '2500000' }, { contract: TOKEN });
    expect(toNotice(VAULT, t, { [TOKEN.toLowerCase()]: { symbol: 'USDX', decimals: 6 } })).toMatchObject({ detail: '2.5 USDX from 0xcccc…cccc', toast: true });
    expect(toNotice(VAULT, t, {})).toMatchObject({ title: 'Unlisted token received', toast: false });
    expect(toNotice(VAULT, ev('Transfer', { from: FROM, to: VAULT, value: '0' }, { contract: TOKEN }), {})).toBeNull();
  });
  it('links withdrawals to the request and skips internal events', () => {
    expect(toNotice(VAULT, ev('WithdrawRequested', { requestId: '3', asset: '0x' + '0'.repeat(40), to: FROM, amount: '500000000000000' }), {})).toMatchObject({ title: 'Withdrawal requested #3', view: 'withdrawals/3', toast: true });
    expect(toNotice(VAULT, ev('LeafUsed', { leafIndex: 1 }), {})).toBeNull();
  });
});

describe('withdrawal amounts', () => {
  const eth = '0x' + '0'.repeat(40);
  const requested = ev('WithdrawRequested', { requestId: '3', asset: eth, to: FROM, amount: '500000000000000' });
  it('names the amount of executed and cancelled requests from the request itself', () => {
    const r = requestsIn([requested]);
    expect(toNotice(VAULT, ev('WithdrawExecuted', { requestId: '3', executor: FROM, amountSent: '500000000000000' }), {}, r)).toMatchObject({ kind: 'execute', tone: 'ok', detail: '0.0005 ETH sent to 0xcccc…cccc', toast: true });
    expect(toNotice(VAULT, ev('WithdrawCancelled', { requestId: '3' }), {}, r)).toMatchObject({ detail: '0.0005 ETH stays in the vault.', toast: true });
  });
  it('still reports the event when the request is not known', () => {
    expect(toNotice(VAULT, ev('WithdrawExecuted', { requestId: '9', amountSent: '1' }), {}, {})).toMatchObject({ title: 'Withdrawal executed #9', detail: 'The withdrawal left the vault.' });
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

  it('colors waiting events yellow, finished ones green, and cancelled ones red', () => {
    const tone = (event: string) => toNotice(VAULT, ev(event, { requestId: '1', asset: FROM, to: FROM, amount: '1', backup: FROM }), {})?.tone;
    expect(['WithdrawRequested', 'WithdrawFlagged', 'ChangeQueued'].map(tone)).toEqual(['wait', 'wait', 'wait']);
    expect(['WithdrawExecuted', 'Spilled'].map(tone)).toEqual(['ok', 'ok']);
    expect(['WithdrawCancelled', 'ChangeCancelled'].map(tone)).toEqual(['bad', 'bad']);
  });
});
