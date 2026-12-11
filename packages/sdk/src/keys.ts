/*
 * Seed → WOTS+ one-time keys → leaves → Merkle tree (DR-15). Pure functions, no network I/O, safe to run
 * in a Web Worker. The seed is an input only; generating or exporting it belongs to ./storage.ts.
 *
 *   pubSeed     = keccak256("QEEP.pubSeed" ‖ seed)
 *   sk(leaf, i) = keccak256("QEEP.sk" ‖ seed ‖ uint32 leaf ‖ uint32 i)
 *   pk_i        = F^15(sk(leaf, i)), step s uses adrs(CHAIN, leaf, i, s)
 *   leaf        = keccak256(pubSeed ‖ adrs(LEAF, leaf, 0, 0) ‖ pk_0 ‖ … ‖ pk_66)
 *   node        = keccak256(pubSeed ‖ adrs(NODE, parentIndex, parentLevel, 0) ‖ left ‖ right)
 */
import { toBytes } from 'viem';
import { ADRS_CHAIN, ADRS_LEAF, ADRS_NODE, LEAVES, TREE_HEIGHT, WOTS_LEN, WOTS_W } from './constants';
import { keccak, toBytes32, toHex, writeAdrs } from './hash';
import type { Hex } from 'viem';

const PUBSEED_TAG = toBytes('QEEP.pubSeed');
const SK_TAG = toBytes('QEEP.sk');

export interface QKeyTree {
  pubSeed: Hex;
  root: Hex;
  /** levels[0] = 1,024 leaves, levels[TREE_HEIGHT] = [root]. Public data, safe to cache. */
  levels: Hex[][];
}

function checkSeed(seed: Uint8Array): void {
  if (!(seed instanceof Uint8Array) || seed.length !== 32) throw new Error('Q-Key seed must be 32 bytes');
}

function checkLeaf(leafIndex: number): void {
  if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= LEAVES) throw new Error(`leaf index out of range: ${leafIndex}`);
}

export function derivePubSeed(seed: Uint8Array): Uint8Array {
  checkSeed(seed);
  const b = new Uint8Array(PUBSEED_TAG.length + 32);
  b.set(PUBSEED_TAG, 0);
  b.set(seed, PUBSEED_TAG.length);
  return keccak(b);
}

export function deriveSk(seed: Uint8Array, leafIndex: number, chain: number): Uint8Array {
  const b = new Uint8Array(SK_TAG.length + 32 + 8);
  b.set(SK_TAG, 0);
  b.set(seed, SK_TAG.length);
  const v = new DataView(b.buffer, SK_TAG.length + 32, 8);
  v.setUint32(0, leafIndex);
  v.setUint32(4, chain);
  return keccak(b);
}

/** Applies F for steps [from, to) of chain `chain` of leaf `leafIndex`. */
export function chainHash(pubSeed: Uint8Array, leafIndex: number, chain: number, x: Uint8Array, from: number, to: number): Uint8Array {
  const buf = new Uint8Array(96);
  buf.set(pubSeed, 0);
  let cur = x;
  for (let s = from; s < to; s++) {
    writeAdrs(buf, 32, ADRS_CHAIN, leafIndex, chain, s);
    buf.set(cur, 64);
    cur = keccak(buf);
  }
  return cur;
}

export function compressLeaf(pubSeed: Uint8Array, leafIndex: number, pk: Uint8Array[]): Uint8Array {
  if (pk.length !== WOTS_LEN) throw new Error('WOTS+ public key must have 67 chains');
  const buf = new Uint8Array(64 + WOTS_LEN * 32);
  buf.set(pubSeed, 0);
  writeAdrs(buf, 32, ADRS_LEAF, leafIndex, 0, 0);
  pk.forEach((p, i) => buf.set(p, 64 + i * 32));
  return keccak(buf);
}

export function hashNode(pubSeed: Uint8Array, parentLevel: number, parentIndex: number, left: Uint8Array, right: Uint8Array): Uint8Array {
  const buf = new Uint8Array(128);
  buf.set(pubSeed, 0);
  writeAdrs(buf, 32, ADRS_NODE, parentIndex, parentLevel, 0);
  buf.set(left, 64);
  buf.set(right, 96);
  return keccak(buf);
}

export function deriveLeaf(seed: Uint8Array, pubSeed: Uint8Array, leafIndex: number): Uint8Array {
  checkLeaf(leafIndex);
  const pk: Uint8Array[] = [];
  for (let i = 0; i < WOTS_LEN; i++) pk.push(chainHash(pubSeed, leafIndex, i, deriveSk(seed, leafIndex, i), 0, WOTS_W - 1));
  return compressLeaf(pubSeed, leafIndex, pk);
}

/** Builds the tree from known public leaves (used by tests and by cached trees). */
export function treeFromLeaves(pubSeed: Hex | Uint8Array, leaves: (Hex | Uint8Array)[]): QKeyTree {
  if (leaves.length !== LEAVES) throw new Error(`expected ${LEAVES} leaves`);
  const ps = toBytes32(pubSeed);
  let level = leaves.map((l) => toBytes32(l));
  const levels: Hex[][] = [level.map(toHex)];
  for (let h = 1; h <= TREE_HEIGHT; h++) {
    const next: Uint8Array[] = [];
    for (let j = 0; j < level.length / 2; j++) next.push(hashNode(ps, h, j, level[2 * j], level[2 * j + 1]));
    level = next;
    levels.push(level.map(toHex));
  }
  return { pubSeed: toHex(ps), root: levels[TREE_HEIGHT][0], levels };
}

/** Derives all 1,024 leaves and the tree (≈ 1 million keccak calls; run it in a worker). */
export function deriveTree(seed: Uint8Array): QKeyTree {
  checkSeed(seed);
  const pubSeed = derivePubSeed(seed);
  const leaves: Uint8Array[] = [];
  for (let i = 0; i < LEAVES; i++) leaves.push(deriveLeaf(seed, pubSeed, i));
  return treeFromLeaves(pubSeed, leaves);
}

/** Merkle authentication path (10 siblings, bottom-up). */
export function proof(tree: QKeyTree, leafIndex: number): Hex[] {
  checkLeaf(leafIndex);
  const out: Hex[] = [];
  let idx = leafIndex;
  for (let h = 0; h < TREE_HEIGHT; h++) {
    out.push(tree.levels[h][idx ^ 1]);
    idx >>= 1;
  }
  return out;
}

/** Root reached from a leaf hash and a proof; mirrors WotsVerifier.climb. */
export function rootFromProof(pubSeed: Hex | Uint8Array, leafIndex: number, leaf: Uint8Array, path: (Hex | Uint8Array)[]): Hex {
  checkLeaf(leafIndex);
  if (path.length !== TREE_HEIGHT) throw new Error('proof must have 10 nodes');
  const ps = toBytes32(pubSeed);
  let node = leaf;
  let idx = leafIndex;
  for (let h = 0; h < TREE_HEIGHT; h++) {
    const sib = toBytes32(path[h]);
    const parent = idx >> 1;
    node = idx & 1 ? hashNode(ps, h + 1, parent, sib, node) : hashNode(ps, h + 1, parent, node, sib);
    idx = parent;
  }
  return toHex(node);
}
