/*
 * WOTS+ (n = 32, w = 16, len = 67) signing and verification, byte-identical to WotsVerifier.sol (DR-15).
 * Digits: the 64 nibbles of the digest, most significant first, then the checksum Σ(15 − d) (≤ 960)
 * as 3 nibbles, most significant first.
 */
import type { Hex } from 'viem';
import { WOTS_LEN, WOTS_LEN1, WOTS_W } from './constants';
import { toBytes32, toHex } from './hash';
import { chainHash, compressLeaf, deriveSk, rootFromProof } from './keys';

export function digits(digest: Hex | Uint8Array): number[] {
  const d = toBytes32(digest);
  const out: number[] = [];
  for (const byte of d) out.push(byte >> 4, byte & 15);
  let csum = 0;
  for (let i = 0; i < WOTS_LEN1; i++) csum += WOTS_W - 1 - out[i];
  out.push((csum >> 8) & 15, (csum >> 4) & 15, csum & 15);
  return out;
}

/** One-time signature. The caller must hold a journal reservation for `leafIndex` (DR-05). */
export function sign(seed: Uint8Array, pubSeed: Hex | Uint8Array, leafIndex: number, digest: Hex | Uint8Array): Hex[] {
  const ps = toBytes32(pubSeed);
  return digits(digest).map((d, i) => toHex(chainHash(ps, leafIndex, i, deriveSk(seed, leafIndex, i), 0, d)));
}

/** Leaf hash implied by a signature (continues each chain to step 15). */
export function leafFromSignature(pubSeed: Hex | Uint8Array, leafIndex: number, digest: Hex | Uint8Array, sig: (Hex | Uint8Array)[]): Uint8Array {
  if (sig.length !== WOTS_LEN) throw new Error('signature must have 67 elements');
  const ps = toBytes32(pubSeed);
  const pk = digits(digest).map((d, i) => chainHash(ps, leafIndex, i, toBytes32(sig[i]), d, WOTS_W - 1));
  return compressLeaf(ps, leafIndex, pk);
}

export function verify(root: Hex, pubSeed: Hex | Uint8Array, leafIndex: number, digest: Hex | Uint8Array, sig: (Hex | Uint8Array)[], path: (Hex | Uint8Array)[]): boolean {
  try {
    return rootFromProof(pubSeed, leafIndex, leafFromSignature(pubSeed, leafIndex, digest, sig), path).toLowerCase() === root.toLowerCase();
  } catch {
    return false;
  }
}

export const WOTS_SIGNATURE_BYTES = WOTS_LEN * 32;
