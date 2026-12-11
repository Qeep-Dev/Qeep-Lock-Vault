/** Lowercase 0x hex helpers shared by the indexer, worker, and API. */
export type Hex = `0x${string}`;

export const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
export const HASH_RE = /^0x[0-9a-fA-F]{64}$/;

export const isAddress = (v: unknown): v is Hex => typeof v === 'string' && ADDRESS_RE.test(v);
export const isHash32 = (v: unknown): v is Hex => typeof v === 'string' && HASH_RE.test(v);
export const lower = <T extends string>(v: T): T => v.toLowerCase() as T;
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
