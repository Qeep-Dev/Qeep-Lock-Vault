/*
 * JSON-RPC chain source (viem). Same contract as FixtureChain: contiguous headers, logs with block hashes,
 * `safe` tag when supported (DR-27), RangeTooLargeError when the provider rejects a log range.
 * Endpoint and provider choice for 46630 are pending (DR-40, DR-51); tested locally against anvil.
 */
import type { Hex } from '@qeep/db';
import { createPublicClient, http, numberToHex, type PublicClient } from 'viem';
import { RangeTooLargeError, type BlockHeader, type ChainSource, type LogQuery, type RawLog } from './source';

export interface RpcSourceOptions {
  /** Reject ranges larger than this before calling the provider (provider log limits, DR-40). */
  maxLogRange?: number;
  /** Parallel header requests. */
  concurrency?: number;
}

const RANGE_ERROR = /range|too many|limit|exceed|10000|block range/i;

export class RpcChainSource implements ChainSource {
  readonly kind = 'rpc' as const;

  constructor(
    readonly chainId: number,
    private readonly client: PublicClient,
    private readonly opts: RpcSourceOptions = {},
  ) {}

  /** Connects and refuses to run when the endpoint serves another chain. */
  static async connect(url: string, expectedChainId: number, opts: RpcSourceOptions = {}): Promise<RpcChainSource> {
    const client = createPublicClient({ transport: http(url, { retryCount: 0 }) });
    const actual = await client.getChainId();
    if (actual !== expectedChainId) throw new Error(`RPC serves chain ${actual}, expected ${expectedChainId}`);
    return new RpcChainSource(expectedChainId, client, opts);
  }

  async head(): Promise<number> {
    return Number(await this.client.getBlockNumber());
  }

  async safe(): Promise<number | null> {
    try {
      const b = await this.client.getBlock({ blockTag: 'safe' });
      return b?.number == null ? null : Number(b.number);
    } catch {
      return null;
    }
  }

  async blocks(from: number, to: number): Promise<BlockHeader[]> {
    const out: BlockHeader[] = [];
    const step = this.opts.concurrency ?? 10;
    for (let n = from; n <= to; n += step) {
      const nums = Array.from({ length: Math.min(step, to - n + 1) }, (_, i) => n + i);
      const got = await Promise.all(nums.map((b) => this.client.getBlock({ blockNumber: BigInt(b) })));
      for (const b of got)
        out.push({ number: Number(b.number), hash: b.hash!.toLowerCase() as Hex, parentHash: b.parentHash.toLowerCase() as Hex, timestamp: Number(b.timestamp) });
    }
    return out;
  }

  async logs(q: LogQuery): Promise<RawLog[]> {
    if (this.opts.maxLogRange && q.toBlock - q.fromBlock + 1 > this.opts.maxLogRange) throw new RangeTooLargeError(`range ${q.fromBlock}-${q.toBlock}`);
    if (q.address && q.address.length === 0) return [];
    let raw: { address: string; topics: string[]; data: string; blockNumber: string; blockHash: string; transactionHash: string; logIndex: string; removed?: boolean }[];
    try {
      raw = (await this.client.request({
        method: 'eth_getLogs',
        params: [{ fromBlock: numberToHex(q.fromBlock), toBlock: numberToHex(q.toBlock), address: q.address, topics: q.topics as never }],
      })) as typeof raw;
    } catch (e) {
      if (RANGE_ERROR.test(String((e as Error).message))) throw new RangeTooLargeError(String((e as Error).message));
      throw e;
    }
    return raw
      .filter((l) => !l.removed)
      .map((l) => ({
        address: l.address.toLowerCase() as Hex,
        topics: l.topics.map((t) => t.toLowerCase() as Hex),
        data: l.data.toLowerCase() as Hex,
        blockNumber: Number(l.blockNumber),
        blockHash: l.blockHash.toLowerCase() as Hex,
        transactionHash: l.transactionHash.toLowerCase() as Hex,
        logIndex: Number(l.logIndex),
      }));
  }
}
