/*
 * Fixture scenarios. Every address and hash here is fictional and holds nothing.
 * Event shapes follow the compiled ABI (@qeep/abi); DR-29 reconciled in Phase 3.
 */
import type { Hex } from '@qeep/db';
import { encodeAbiParameters } from 'viem';
import { FixtureChain, type FixtureEvent } from '../src/fixture-source';

export const CHAIN_ID = 31337;
export const FACTORY = '0xfac7000000000000000000000000000000000001' as Hex;
export const VAULT_A = '0xa000000000000000000000000000000000000a01' as Hex;
export const VAULT_B = '0xb000000000000000000000000000000000000b01' as Hex;
export const ROOT_1 = `0x${'11'.repeat(32)}` as Hex;
export const ROOT_2 = `0x${'22'.repeat(32)}` as Hex;
export const PUB_SEED_1 = `0x${'44'.repeat(32)}` as Hex;
export const PUB_SEED_2 = `0x${'33'.repeat(32)}` as Hex;
export const OWNER = '0x0000000000000000000000000000000000000e01' as Hex;
export const BACKUP = '0x0000000000000000000000000000000000000b0b' as Hex;
export const BACKUP_2 = '0x0000000000000000000000000000000000000b0c' as Hex;
export const CANCEL_ONLY = '0x0000000000000000000000000000000000000c01' as Hex;
export const TK_HUMAN = '0x0000000000000000000000000000000000000d01' as Hex;
export const TK_BOT = '0x0000000000000000000000000000000000000d02' as Hex;
export const TK_NEW = '0x0000000000000000000000000000000000000d03' as Hex;
export const DEST_1 = '0x0000000000000000000000000000000000001001' as Hex;
export const DEST_2 = '0x0000000000000000000000000000000000001002' as Hex;
export const DEST_3 = '0x0000000000000000000000000000000000001003' as Hex;
export const TOKEN = '0x00000000000000000000000000000000000070c1' as Hex;
export const ETH = '0x0000000000000000000000000000000000000000' as Hex;
export const ONE_ETH = 10n ** 18n;
export const DRIP_24H = 86_400n;

/** Change kind ids and cancel "via" ids (QTypes.sol enums). */
export const KIND = { BACKUP: 0, ROOT: 1, TK_ADD: 2, TK_REMOVE: 3, CANCEL_ADDR: 4, ASSET_REMOVE: 5 } as const;
export const VIA = { qkey: 0, cancel_addr: 1 } as const;

export const addrData = (a: Hex) => encodeAbiParameters([{ type: 'address' }], [a]);
export const rootData = (root: Hex, pubSeed: Hex) => encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [root, pubSeed]);

export const ev = {
  vaultCreated: (vault: Hex, root: Hex, timekeepers: Hex[] = [TK_HUMAN, TK_BOT]): FixtureEvent => ({
    contract: FACTORY,
    event: 'VaultCreated',
    args: { vault, root, creator: OWNER, backup: BACKUP, cancelAddr: CANCEL_ONLY, defaultDrip: DRIP_24H, timekeepers, pubSeed: PUB_SEED_1 },
  }),
  ethIn: (vault: Hex, amount: bigint): FixtureEvent => ({ contract: vault, event: 'EthReceived', args: { from: OWNER, amount } }),
  tokenIn: (vault: Hex, value: bigint): FixtureEvent => ({ contract: TOKEN, event: 'Transfer', args: { from: OWNER, to: vault, value } }),
  leaf: (vault: Hex, leafIndex: number, action: number, nonce: bigint, keyEpoch = 0n): FixtureEvent => ({
    contract: vault,
    event: 'LeafUsed',
    args: { leafIndex, keyEpoch, action, nonce },
  }),
  request: (vault: Hex, requestId: bigint, asset: Hex, to: Hex, amount: bigint, executeAfter: bigint, epoch = 0n): FixtureEvent => ({
    contract: vault,
    event: 'WithdrawRequested',
    args: { requestId, asset, to, amount, executeAfter, epoch },
  }),
  cancel: (vault: Hex, requestId: bigint, by: Hex, via: number): FixtureEvent => ({ contract: vault, event: 'WithdrawCancelled', args: { requestId, by, via } }),
  flag: (vault: Hex, requestId: bigint, timekeeper: Hex, newExecuteAfter: bigint): FixtureEvent => ({
    contract: vault,
    event: 'WithdrawFlagged',
    args: { requestId, timekeeper, newExecuteAfter },
  }),
  execute: (vault: Hex, requestId: bigint, executor: Hex, amountSent: bigint): FixtureEvent => ({
    contract: vault,
    event: 'WithdrawExecuted',
    args: { requestId, executor, amountSent },
  }),
  spilled: (vault: Hex, newEpoch: bigint): FixtureEvent => ({ contract: vault, event: 'Spilled', args: { backup: BACKUP_2, newEpoch } }),
  spillAsset: (vault: Hex, asset: Hex, amount: bigint, ok: boolean): FixtureEvent => ({ contract: vault, event: 'SpillAsset', args: { asset, amount, ok } }),
  changeQueued: (vault: Hex, kind: number, data: Hex, effectiveAt: bigint): FixtureEvent => ({
    contract: vault,
    event: 'ChangeQueued',
    args: { kind, data, effectiveAt },
  }),
  changeCancelled: (vault: Hex, kind: number, by: Hex): FixtureEvent => ({ contract: vault, event: 'ChangeCancelled', args: { kind, by } }),
  changeApplied: (vault: Hex, kind: number): FixtureEvent => ({ contract: vault, event: 'ChangeApplied', args: { kind } }),
  assetAdded: (vault: Hex, token: Hex): FixtureEvent => ({ contract: vault, event: 'AssetAdded', args: { token } }),
};

/**
 * Basic lifecycle across two vaults that share a root (UF-06 restore lookup):
 * create, deposits, requests, flag, cancel-only cancel, execute, backup change, Spill closing open requests.
 * Leaves `padding` empty blocks on top so every event is at or below the safe block.
 */
export function basicLifecycle(chain: FixtureChain, padding = 5) {
  const t = (n: number) => BigInt(chain.timeOf(n));
  chain.mine([ev.vaultCreated(VAULT_A, ROOT_1)]); // 1
  chain.mine([ev.vaultCreated(VAULT_B, ROOT_1, [TK_HUMAN]), ev.ethIn(VAULT_A, 5n * ONE_ETH), ev.tokenIn(VAULT_A, 1_000_000n)]); // 2
  chain.mine([ev.leaf(VAULT_A, 0, 0, 0n), ev.request(VAULT_A, 1n, ETH, DEST_1, ONE_ETH, t(3) + DRIP_24H)]); // 3
  chain.mine([ev.flag(VAULT_A, 1n, TK_HUMAN, t(3) + DRIP_24H + 8n * 3600n)]); // 4
  chain.mine([ev.leaf(VAULT_A, 1, 0, 1n), ev.request(VAULT_A, 2n, TOKEN, DEST_2, 500_000n, t(5) + DRIP_24H)]); // 5
  chain.mine([ev.cancel(VAULT_A, 2n, CANCEL_ONLY, VIA.cancel_addr)]); // 6
  chain.mine([ev.execute(VAULT_A, 1n, DEST_3, ONE_ETH)]); // 7
  chain.mine([ev.leaf(VAULT_A, 2, 3, 2n), ev.changeQueued(VAULT_A, KIND.BACKUP, addrData(BACKUP_2), t(8) + DRIP_24H * 7n)]); // 8
  chain.mine([ev.changeApplied(VAULT_A, KIND.BACKUP), ev.changeQueued(VAULT_A, KIND.TK_ADD, addrData(TK_NEW), t(9) + 3600n)]); // 9
  chain.mine([
    ev.leaf(VAULT_A, 3, 0, 3n),
    ev.request(VAULT_A, 3n, ETH, DEST_1, 2n * ONE_ETH, t(10) + DRIP_24H),
    ev.leaf(VAULT_A, 4, 0, 4n),
    ev.request(VAULT_A, 4n, ETH, DEST_3, ONE_ETH, t(10) + DRIP_24H),
  ]); // 10
  chain.mine([ev.leaf(VAULT_A, 5, 2, 5n), ev.spilled(VAULT_A, 1n), ev.spillAsset(VAULT_A, ETH, 2n * ONE_ETH, true), ev.spillAsset(VAULT_A, TOKEN, 1_000_000n, false)]); // 11
  chain.mine([ev.leaf(VAULT_B, 0, 0, 0n), ev.request(VAULT_B, 1n, ETH, DEST_2, ONE_ETH, t(12) + DRIP_24H)]); // 12
  chain.mineEmpty(padding);
  return chain;
}

export function newChain(chainId = CHAIN_ID) {
  return new FixtureChain(chainId);
}

export const INDEXER_CONFIG = { chainId: CHAIN_ID, factory: FACTORY, startBlock: 1 };
