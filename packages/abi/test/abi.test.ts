import { toEventSignature } from 'viem';
import { describe, expect, it } from 'vitest';
import { FACTORY_EVENTS, VAULT_EVENTS, qVaultAbi } from '../src';

describe('compiled ABI', () => {
  it('exposes the event set the indexer consumes', () => {
    expect(FACTORY_EVENTS.map(toEventSignature)).toEqual([
      'VaultCreated(address,bytes32,address,address,address,uint64,address[],bytes32)',
    ]);
    expect(VAULT_EVENTS.map((e) => e.name).sort()).toEqual(
      ['AssetAdded', 'ChangeApplied', 'ChangeCancelled', 'ChangeQueued', 'EthReceived', 'LeafUsed', 'SpillAsset', 'Spilled', 'WithdrawCancelled', 'WithdrawExecuted', 'WithdrawFlagged', 'WithdrawRequested'].sort(),
    );
  });

  it('keeps the QSig layout (67 + 10 words)', () => {
    const fn = qVaultAbi.find((x) => x.type === 'function' && x.name === 'spill');
    expect(JSON.stringify(fn)).toContain('bytes32[67]');
    expect(JSON.stringify(fn)).toContain('bytes32[10]');
  });
});
