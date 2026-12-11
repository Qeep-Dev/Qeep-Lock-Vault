/*
 * Tweakable keccak256 hash (DR-15), byte-identical to contracts/src/WotsVerifier.sol.
 *   adrs = uint32 type ‖ uint32 leaf ‖ uint32 chain ‖ uint32 step ‖ 16 zero bytes
 *   F(pubSeed, adrs, x) = keccak256(pubSeed ‖ adrs ‖ x)
 */
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes, type Hex } from 'viem';

export type Bytes32 = Uint8Array;

export function writeAdrs(buf: Uint8Array, offset: number, type: number, leaf: number, chain: number, step: number): void {
  const v = new DataView(buf.buffer, buf.byteOffset + offset, 32);
  v.setUint32(0, type);
  v.setUint32(4, leaf);
  v.setUint32(8, chain);
  v.setUint32(12, step);
  for (let i = 16; i < 32; i++) v.setUint8(i, 0);
}

export function adrs(type: number, leaf: number, chain: number, step: number): Uint8Array {
  const b = new Uint8Array(32);
  writeAdrs(b, 0, type, leaf, chain, step);
  return b;
}

export const keccak = (data: Uint8Array): Uint8Array => keccak_256(data);

export const toHex = (b: Uint8Array): Hex => bytesToHex(b);

export function toBytes32(h: Hex | Uint8Array): Uint8Array {
  const b = typeof h === 'string' ? hexToBytes(h) : h;
  if (b.length !== 32) throw new Error(`expected 32 bytes, got ${b.length}`);
  return b;
}
