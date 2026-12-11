/*
 * Chain access used by the indexer. FixtureChain (tests) and RpcChainSource (viem, `safe` tag with
 * `latest - 20` fallback, DR-27; verified on local anvil). Endpoints for 46630 wait for DR-40 and DR-51.
 */
import type { Hex } from '@qeep/db';

export interface BlockHeader {
  number: number;
  hash: Hex;
  parentHash: Hex;
  /** Unix seconds. */
  timestamp: number;
}

export interface RawLog {
  address: Hex;
  topics: Hex[];
  data: Hex;
  blockNumber: number;
  blockHash: Hex;
  transactionHash: Hex;
  logIndex: number;
}

export interface LogQuery {
  fromBlock: number;
  toBlock: number;
  /** Contract addresses; undefined means any contract. */
  address?: Hex[];
  /** Per-position topic filters: a value, any of several values, or null for any. */
  topics?: (Hex | Hex[] | null)[];
}

export interface ChainSource {
  readonly kind: 'fixture' | 'rpc';
  readonly chainId: number;
  head(): Promise<number>;
  /** Block number of the `safe` tag, or null when the chain does not support it. */
  safe(): Promise<number | null>;
  /** Headers for [from, to], ascending. */
  blocks(from: number, to: number): Promise<BlockHeader[]>;
  logs(q: LogQuery): Promise<RawLog[]>;
}

/** The source rejected the request because the range is too large; the indexer halves the batch. */
export class RangeTooLargeError extends Error {}
