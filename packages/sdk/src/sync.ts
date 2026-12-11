/*
 * Chain sync and signing (DR-04, DR-06). Every value that goes into a signature is read from the chain
 * immediately before signing, never from the indexer or the API.
 */
import { qVaultAbi } from '@qeep/abi';
import type { Address, Hex, PublicClient } from 'viem';
import { LEAVES } from './constants';
import { LeafJournal, StaleKeyError, type JournalEntry } from './journal';
import { proof, type QKeyTree } from './keys';
import { hashAction, type Action, type ActionContext, type QSig } from './message';
import { sign } from './wots';

export interface VaultChainState extends ActionContext {
  /** Effective root (pending root changes past effectiveAt already applied, DR-21). */
  root: Hex;
  pubSeed: Hex;
  /** Latest block timestamp, used for validUntil. */
  timestamp: bigint;
}

/** Direct chain reads; `viemVaultReader` implements it against a QVault. */
export interface ChainReader {
  state(): Promise<VaultChainState>;
  isLeafUsed(leafIndex: number): Promise<boolean>;
  /** Optional fast path: the 4 bitmap words of the effective key epoch. */
  bitmapWords?(): Promise<bigint[]>;
}

/**
 * Reader for a deployed QVault. Every call goes to the RPC (no indexer, no cache across calls) so
 * signing always uses fresh chain values (DR-04).
 */
export function viemVaultReader(client: PublicClient, vault: Address): ChainReader {
  const read = <T>(functionName: string, args: unknown[] = []) => client.readContract({ address: vault, abi: qVaultAbi, functionName, args } as never) as Promise<T>;
  return {
    async state() {
      const [ctx, cfg, block] = await Promise.all([
        read<readonly [bigint, Address, bigint, bigint, bigint]>('actionContext'),
        read<{ root: Hex; pubSeed: Hex }>('currentConfig'),
        client.getBlock(),
      ]);
      return { chainId: ctx[0], vault, nonce: ctx[2], requestEpoch: ctx[3], keyEpoch: ctx[4], root: cfg.root, pubSeed: cfg.pubSeed, timestamp: block.timestamp };
    },
    isLeafUsed: (i) => read<boolean>('isLeafUsed', [i]),
    bitmapWords: () => Promise.all([0n, 1n, 2n, 3n].map((w) => read<bigint>('leafBitmap', [w]))),
  };
}

/** Refuses to sign when the device's Q-Key is not the vault's effective key (stale backup after rotation). */
export function assertSameKey(tree: QKeyTree, chain: VaultChainState): void {
  if (tree.root.toLowerCase() !== chain.root.toLowerCase() || tree.pubSeed.toLowerCase() !== chain.pubSeed.toLowerCase())
    throw new StaleKeyError('This Q-Key is not the active key of the vault (rotated or different key)');
}

/** Highest used leaf on chain in the current key epoch, or -1 (binary search is unsafe: leaves are not used in order). */
export async function maxUsedOnChain(reader: ChainReader): Promise<number> {
  if (reader.bitmapWords) {
    const words = await reader.bitmapWords();
    for (let w = words.length - 1; w >= 0; w--) if (words[w] !== 0n) return w * 256 + words[w].toString(2).length - 1;
    return -1;
  }
  for (let i = LEAVES - 1; i >= 0; i--) if (await reader.isLeafUsed(i)) return i;
  return -1;
}

/** After restoring a Q-Key backup: sync from chain and raise the selection floor (DR-06). */
export async function syncAfterRestore(reader: ChainReader, journal: LeafJournal, tree: QKeyTree): Promise<number> {
  const chain = await reader.state();
  assertSameKey(tree, chain);
  const s = await journal.state();
  if (BigInt(s.keyEpoch) !== chain.keyEpoch) throw new StaleKeyError(`backup key epoch ${s.keyEpoch} differs from chain ${chain.keyEpoch}`);
  return journal.applyRestoreFloor(await maxUsedOnChain(reader));
}

export interface SignedAction {
  action: Action;
  digest: Hex;
  entry: JournalEntry;
  qsig: QSig;
}

/**
 * Reserve → sign → persist → return the payload. The action must have been built from `reader.state()`
 * fetched just before this call. Calling it again with the same action returns the identical payload.
 */
export async function signAction(seed: Uint8Array, tree: QKeyTree, journal: LeafJournal, reader: ChainReader, action: Action): Promise<SignedAction> {
  const chain = await reader.state();
  assertSameKey(tree, chain);
  if (chain.nonce !== action.nonce || chain.keyEpoch !== action.keyEpoch || chain.requestEpoch !== action.requestEpoch)
    throw new StaleKeyError('action context differs from the chain; rebuild it from fresh chain reads');
  if (action.vault.toLowerCase() !== (chain.vault as Address).toLowerCase() || action.chainId !== chain.chainId) throw new Error('action targets another vault or chain');
  if (action.validUntil <= chain.timestamp) throw new Error('validUntil is already in the past');
  const digest = hashAction(action);
  const prior = await journal.payload(digest);
  if (prior) {
    const entry = (await journal.state()).entries.find((e) => e.leafIndex === prior.leafIndex)!;
    return { action, digest, entry, qsig: prior };
  }
  const entry = await journal.reserve(action, (i) => reader.isLeafUsed(i));
  const qsig: QSig = { leafIndex: entry.leafIndex, sig: sign(seed, tree.pubSeed, entry.leafIndex, digest), proof: proof(tree, entry.leafIndex), validUntil: action.validUntil };
  await journal.recordSigned(entry.leafIndex, qsig);
  return { action, digest, entry: { ...entry, status: 'signed', sig: qsig.sig, proof: qsig.proof }, qsig };
}
