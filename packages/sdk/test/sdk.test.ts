import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hexToBytes, type Address, type Hex } from 'viem';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ActionType,
  ChangeKind,
  ETH,
  FIRST_RESERVED_LEAF,
  LEAVES,
  LeafJournal,
  NoLeafAvailableError,
  StaleKeyError,
  cancelAction,
  deriveTree,
  digits,
  encodeAction,
  hashAction,
  memoryStore,
  proof,
  queueChangeAction,
  encodeChangeData,
  requestAction,
  signAction,
  spillAction,
  syncAfterRestore,
  treeFromLeaves,
  verify,
  sign,
  addAssetAction,
  type ActionContext,
  type ChainReader,
  type QKeyTree,
  type VaultChainState,
} from '../src';
import { backupChainId, exportBackup, generateSeed, importBackup, WrongPassphraseError, type QKeyBackupV1 } from '../src/storage';

const vec = (f: string) => JSON.parse(readFileSync(join(__dirname, '..', 'test-vectors', f), 'utf8'));
const A = vec('qkey-a.json');
const ACTIONS = vec('actions.json');
const seedA = hexToBytes(A.seed as Hex);
let tree: QKeyTree;

beforeAll(() => {
  tree = treeFromLeaves(A.pubSeed, A.leaves);
});

const VAULT: Address = '0x00000000000000000000000000000000000000aa';
const TO: Address = '0x00000000000000000000000000000000000000bb';

/** In-memory chain double for the signing preflight. */
function fakeChain(t: QKeyTree, over: Partial<VaultChainState> = {}) {
  const used = new Set<number>();
  const s: VaultChainState = { chainId: 31337n, vault: VAULT, nonce: 0n, requestEpoch: 0n, keyEpoch: 0n, root: t.root, pubSeed: t.pubSeed, timestamp: 1_000n, ...over };
  const reader: ChainReader = { state: async () => ({ ...s }), isLeafUsed: async (i) => used.has(i) };
  return { s, used, reader };
}

const ctxOf = (s: VaultChainState): ActionContext => ({ chainId: s.chainId, vault: s.vault, nonce: s.nonce, requestEpoch: s.requestEpoch, keyEpoch: s.keyEpoch });

describe('keys (AC-05)', () => {
  it('derives the same tree as the shared vector, deterministically', () => {
    const t = deriveTree(seedA);
    expect(t.root).toBe(A.root);
    expect(t.pubSeed).toBe(A.pubSeed);
    expect(t.levels[0]).toHaveLength(LEAVES);
    expect(t.levels[0]).toEqual(A.leaves);
  });

  it('a different seed gives a different root', () => {
    expect(vec('qkey-b.json').root).not.toBe(A.root);
  });

  it('the public API does not expose seed generation or decryption', async () => {
    const api = await import('../src');
    expect(Object.keys(api)).not.toContain('generateSeed');
    expect(Object.keys(api)).not.toContain('importBackup');
  });
});

describe('wots (AC-06)', () => {
  it('checksum digits follow the pinned layout', () => {
    const zero = digits(('0x' + '00'.repeat(32)) as Hex);
    expect(zero.slice(64)).toEqual([3, 12, 0]); // 960 = 0x3c0
    const ff = digits(('0x' + 'ff'.repeat(32)) as Hex);
    expect(ff.slice(64)).toEqual([0, 0, 0]);
    expect(ff).toHaveLength(67);
  });

  it('verifies every shared vector signature', () => {
    for (const c of ACTIONS.cases) expect(verify(ACTIONS.root, ACTIONS.pubSeed, c.leafIndex, c.digest, c.sig, c.proof)).toBe(true);
  });

  it('rejects one-bit changes in signature, proof, leaf index, and message', () => {
    const c = ACTIONS.cases[0];
    const flip = (h: Hex, bit: number): Hex => {
      const b = hexToBytes(h);
      b[bit >> 3] ^= 1 << (bit & 7);
      return ('0x' + Buffer.from(b).toString('hex')) as Hex;
    };
    for (let k = 0; k < 40; k++) {
      const bit = (k * 37) % 256;
      const sig = [...c.sig];
      sig[k % 67] = flip(sig[k % 67], bit);
      expect(verify(ACTIONS.root, ACTIONS.pubSeed, c.leafIndex, c.digest, sig, c.proof)).toBe(false);
      const pr = [...c.proof];
      pr[k % 10] = flip(pr[k % 10], bit);
      expect(verify(ACTIONS.root, ACTIONS.pubSeed, c.leafIndex, c.digest, c.sig, pr)).toBe(false);
      expect(verify(ACTIONS.root, ACTIONS.pubSeed, c.leafIndex, flip(c.digest, bit), c.sig, c.proof)).toBe(false);
    }
    expect(verify(ACTIONS.root, ACTIONS.pubSeed, c.leafIndex ^ 1, c.digest, c.sig, c.proof)).toBe(false);
  });
});

describe('message (AC-08)', () => {
  it('reproduces the vector encodings and digests', () => {
    for (const c of ACTIONS.cases) {
      const a = c.action;
      const action = {
        chainId: BigInt(a.chainId),
        vault: a.vault,
        nonce: BigInt(a.nonce),
        requestEpoch: BigInt(a.requestEpoch),
        keyEpoch: BigInt(a.keyEpoch),
        actionType: a.actionType,
        asset: a.asset,
        to: a.to,
        amount: BigInt(a.amount),
        delay: BigInt(a.delay),
        ref: BigInt(a.ref),
        dataHash: a.dataHash,
        validUntil: BigInt(a.validUntil),
      };
      expect(encodeAction(action)).toBe(c.encoded);
      expect(hashAction(action)).toBe(c.digest);
      expect((c.encoded.length - 2) / 64).toBe(14); // 14 static words
    }
  });

  it('every domain field changes the digest', () => {
    const ctx: ActionContext = { chainId: 1n, vault: VAULT, nonce: 0n, requestEpoch: 0n, keyEpoch: 0n };
    const a = requestAction(ctx, { asset: ETH, to: TO, amount: 1n, delay: 3600n }, 99n);
    const base = hashAction(a);
    const variants = [
      { ...a, chainId: 2n },
      { ...a, vault: TO },
      { ...a, nonce: 1n },
      { ...a, requestEpoch: 1n },
      { ...a, keyEpoch: 1n },
      { ...a, actionType: ActionType.CANCEL },
      { ...a, amount: 2n },
      { ...a, delay: 3601n },
      { ...a, validUntil: 100n },
    ];
    for (const v of variants) expect(hashAction(v as typeof a)).not.toBe(base);
  });
});

describe('journal and signing (AC-11, DR-05, DR-06, DR-16)', () => {
  async function setup(over: Partial<VaultChainState> = {}) {
    const chain = fakeChain(tree, over);
    const store = memoryStore(LeafJournal.initial(tree.root, chain.s.keyEpoch));
    const journal = new LeafJournal(store);
    return { ...chain, store, journal };
  }

  it('reserves before signing and returns the identical payload on retry', async () => {
    const { reader, journal, s, store } = await setup();
    const a = requestAction(ctxOf(s), { asset: ETH, to: TO, amount: 5n, delay: 3600n }, 2_000n);
    const first = await signAction(seedA, tree, journal, reader, a);
    expect(store.snapshot()!.entries[0]).toMatchObject({ leafIndex: 0, status: 'signed' });
    const retry = await signAction(seedA, tree, journal, reader, a);
    expect(retry.qsig).toEqual(first.qsig);
    expect(verify(tree.root, tree.pubSeed, first.qsig.leafIndex, first.digest, first.qsig.sig, first.qsig.proof)).toBe(true);
  });

  it('two concurrent signatures for different messages never share a leaf', async () => {
    const { reader, journal, s } = await setup();
    const ctx = ctxOf(s);
    const [x, y] = await Promise.all([
      signAction(seedA, tree, journal, reader, requestAction(ctx, { asset: ETH, to: TO, amount: 1n, delay: 3600n }, 2_000n)),
      signAction(seedA, tree, journal, reader, requestAction(ctx, { asset: ETH, to: TO, amount: 2n, delay: 3600n }, 2_000n)),
    ]);
    expect(x.qsig.leafIndex).not.toBe(y.qsig.leafIndex);
  });

  it('an expired reservation is never reused; a new message takes a new leaf', async () => {
    const { reader, journal, s } = await setup();
    const a = requestAction(ctxOf(s), { asset: ETH, to: TO, amount: 1n, delay: 3600n }, 2_000n);
    const first = await signAction(seedA, tree, journal, reader, a);
    await journal.markExpired(first.qsig.leafIndex);
    const again = await signAction(seedA, tree, journal, reader, { ...a, validUntil: 3_000n });
    expect(again.qsig.leafIndex).toBe(first.qsig.leafIndex + 1);
  });

  it('skips leaves already used on chain', async () => {
    const { reader, journal, s, used } = await setup();
    used.add(0);
    used.add(1);
    const r = await signAction(seedA, tree, journal, reader, spillAction(ctxOf(s), 2_000n));
    expect(r.qsig.leafIndex).toBe(2);
  });

  it('reserved leaves only serve SPILL, CANCEL, CANCEL_CHANGE, and QUEUE_CHANGE(ROOT)', async () => {
    const { reader, journal, s, used } = await setup();
    for (let i = 0; i < FIRST_RESERVED_LEAF; i++) used.add(i);
    const ctx = ctxOf(s);
    await expect(signAction(seedA, tree, journal, reader, requestAction(ctx, { asset: ETH, to: TO, amount: 1n, delay: 3600n }, 2_000n))).rejects.toBeInstanceOf(NoLeafAvailableError);
    await expect(signAction(seedA, tree, journal, reader, addAssetAction(ctx, TO, 2_000n))).rejects.toBeInstanceOf(NoLeafAvailableError);
    const sp = await signAction(seedA, tree, journal, reader, spillAction(ctx, 2_000n));
    expect(sp.qsig.leafIndex).toBe(FIRST_RESERVED_LEAF);
    const rot = await signAction(seedA, tree, journal, reader, queueChangeAction(ctx, ChangeKind.ROOT, encodeChangeData(ChangeKind.ROOT, { root: tree.root, pubSeed: tree.pubSeed }), 2_000n));
    expect(rot.qsig.leafIndex).toBe(FIRST_RESERVED_LEAF + 1);
    const c = await signAction(seedA, tree, journal, reader, cancelAction(ctx, 1n, 2_000n));
    expect(c.qsig.leafIndex).toBe(FIRST_RESERVED_LEAF + 2);
  });

  it('stale backup restore: first selected leaf is above max(used) + 16 and never a used leaf (DR-06)', async () => {
    const { reader, journal, s, used } = await setup();
    for (const i of [0, 1, 2, 3, 4]) used.add(i); // used on another device, unknown to this backup
    const floor = await syncAfterRestore(reader, journal, tree);
    expect(floor).toBe(4 + 16 + 1);
    const r = await signAction(seedA, tree, journal, reader, spillAction(ctxOf(s), 2_000n));
    expect(r.qsig.leafIndex).toBeGreaterThan(4 + 16);
  });

  it('refuses to sign after the root rotated (stale Q-Key)', async () => {
    const other = vec('qkey-b.json');
    const { reader, journal, s } = await setup({ root: other.root, pubSeed: other.pubSeed, keyEpoch: 1n });
    await expect(syncAfterRestore(reader, journal, tree)).rejects.toBeInstanceOf(StaleKeyError);
    await expect(signAction(seedA, tree, journal, reader, spillAction(ctxOf(s), 2_000n))).rejects.toBeInstanceOf(StaleKeyError);
  });

  it('refuses an action built from a stale nonce or a past validUntil', async () => {
    const { reader, journal, s } = await setup({ nonce: 3n });
    await expect(signAction(seedA, tree, journal, reader, spillAction({ ...ctxOf(s), nonce: 2n }, 2_000n))).rejects.toBeInstanceOf(StaleKeyError);
    await expect(signAction(seedA, tree, journal, reader, spillAction(ctxOf(s), 1_000n))).rejects.toThrow(/validUntil/);
  });

  it('direct sign is deterministic for a reserved leaf', () => {
    const d = ACTIONS.cases[1].digest;
    expect(sign(seedA, tree.pubSeed, 5, d)).toEqual(sign(seedA, tree.pubSeed, 5, d));
    expect(proof(tree, 5)).toHaveLength(10);
  });
});

describe('storage (DR-18, AC-09)', () => {
  const weak = { m: 1024, t: 1, allowWeak: true } as const; // test-only parameters

  it('round-trips the seed and journal; restoring yields the same root', async () => {
    const seed = generateSeed();
    const journal = LeafJournal.initial(A.root, 0n);
    const file = await exportBackup({ seed, keyEpoch: 0n, journal }, 'correct horse', { chainId: 31337, vaults: [{ chainId: 31337, address: VAULT }] }, weak);
    expect(JSON.stringify(file)).not.toContain(Buffer.from(seed).toString('hex'));
    const back = await importBackup(JSON.stringify(file), 'correct horse');
    expect(Buffer.from(back.seed).equals(Buffer.from(seed))).toBe(true);
    expect(back.journal).toEqual(journal);
  });

  it('a wrong passphrase or an edited header fails without revealing content', async () => {
    const file = await exportBackup({ seed: generateSeed(), keyEpoch: 0n, journal: null }, 'pw-1', { chainId: 4663 }, weak);
    await expect(importBackup(file, 'pw-2')).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(importBackup({ ...file, vaults: [{ chainId: 1, address: TO }] }, 'pw-1')).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  it('a backup is bound to its chain; editing or removing the chain id breaks it', async () => {
    const file = await exportBackup({ seed: generateSeed(), keyEpoch: 0n, journal: null }, 'pw', { chainId: 46630 }, weak);
    expect(backupChainId(file)).toBe(46630);
    await expect(importBackup({ ...file, chainId: 4663 }, 'pw')).rejects.toBeInstanceOf(WrongPassphraseError);
    const main = await exportBackup({ seed: generateSeed(), keyEpoch: 0n, journal: null }, 'pw', { chainId: 4663 }, weak);
    const { chainId: _, ...without } = main;
    expect(backupChainId(without)).toBe(46630);
    await expect(importBackup(without, 'pw')).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  it('opens a backup made before chain ids existed and treats it as testnet', async () => {
    // Made on December 25, 2026 by the previous version of exportBackup, with a throwaway seed (32 bytes of 0x07).
    const old: QKeyBackupV1 = {"version":1,"kdf":{"alg":"argon2id","m":1024,"t":1,"p":1,"salt":"0x7bfee7efb1978535534a7f75d357d60d"},"cipher":{"alg":"AES-256-GCM","iv":"0xf9981ba6be4fc0af80ed16d1"},"vaults":[],"createdAt":"2026-12-25T12:23:59.909Z","ciphertext":"0x8f21ac150c74655f090a9da13ee77994a3d9964618f451309bf0408848a415f56fa70b5fc28b8fce3a2961afbb3e779641384dc30c79f057a77d26b1034e18b225ed562c98181fc51c0b612b1819a3030712fa91b1f6a6cdf47a8bf75e22910dec6cafbe8f68ec316fbfde7cf230073772dbad4edf839430d68915"};
    expect(backupChainId(old)).toBe(46630);
    expect(Buffer.from((await importBackup(old, 'old pass')).seed).toString('hex')).toBe('07'.repeat(32));
  });

  it('refuses KDF parameters below the DR-18 minimum unless explicitly marked as a test', async () => {
    await expect(exportBackup({ seed: generateSeed(), keyEpoch: 0n, journal: null }, 'pw', { chainId: 4663 }, { m: 1024, t: 1 })).rejects.toThrow(/minimum/);
  });

  it('default parameters (64 MiB, t = 3) work', async () => {
    const seed = generateSeed();
    const file = await exportBackup({ seed, keyEpoch: 2n, journal: null }, 'pw', { chainId: 4663 });
    expect(file.kdf).toMatchObject({ alg: 'argon2id', m: 65536, t: 3, p: 1 });
    expect((await importBackup(file, 'pw')).keyEpoch).toBe(2n);
  });
});
