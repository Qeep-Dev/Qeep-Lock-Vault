import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContractFunctionExecutionError, HttpRequestError, InsufficientFundsError, TimeoutError, UserRejectedRequestError, WaitForTransactionReceiptTimeoutError, type BaseError } from 'viem';
import { TxUnconfirmedError, confirmTx, type TxStageEvent } from './actions';
import { UserError, explainError, explainRead } from './errors';

const url = 'https://rpc.example.test/';
const http = (status?: number) => new HttpRequestError({ url, status, body: { method: 'eth_getBlockByNumber', params: ['latest', false] }, details: 'Failed to fetch' });
const wrapped = (cause: BaseError) => new ContractFunctionExecutionError(cause, { abi: [], functionName: 'currentConfig', args: [] });
const RAW = /https?:|viem|request body|eth_|0x|version|\{|fetch/i;

const client = vi.hoisted(() => ({ waitForTransactionReceipt: vi.fn() }));
vi.mock('./wagmi', () => ({ readClient: () => client }));

describe('error copy', () => {
  afterEach(() => vi.restoreAllMocks());

  it('never shows library text', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const errors = [http(), http(429), http(503), wrapped(http()), new TimeoutError({ url, body: {} }), new InsufficientFundsError(), new UserRejectedRequestError(new Error('x')), new WaitForTransactionReceiptTimeoutError({ hash: '0x12' }), new Error('leaf 5 is expired: {"a":1}'), new TypeError('Failed to fetch'), 'https://boom'];
    for (const e of errors) {
      expect(explainError(e)).not.toMatch(RAW);
      const r = explainRead(e);
      expect(r.title + r.message).not.toMatch(RAW);
    }
  });

  it('names the cause it knows', () => {
    expect(explainRead(wrapped(http())).title).toBe('We can’t reach the network right now');
    expect(explainRead(http(429)).title).toBe('The network is busy');
    expect(explainError(wrapped(http()))).toContain('Check your internet connection');
    expect(explainError(new InsufficientFundsError())).toContain('does not have enough ETH');
    expect(explainError(new UserRejectedRequestError(new Error('x')))).toContain('Nothing was sent');
    expect(explainError(new UserError('Unlock your Q-Key first.'))).toBe('Unlock your Q-Key first.');
    expect(explainError(new Error('Unsupported Q-Key backup format'))).toBe('This file is not a supported Q-Key backup.');
  });

  it('does not call a sent transaction failed when the network stops answering', async () => {
    client.waitForTransactionReceipt.mockRejectedValueOnce(http());
    const seen: TxStageEvent['stage'][] = [];
    await expect(confirmTx('0x12', (e) => seen.push(e.stage))).rejects.toBeInstanceOf(TxUnconfirmedError);
    expect(seen).toEqual(['submitted', 'unconfirmed']);
  });
});
