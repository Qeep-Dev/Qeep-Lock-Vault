/*
 * JSON-RPC chain source (viem). Same contract as FixtureChain: contiguous headers, logs with block hashes,
 * `safe` tag when supported (DR-27), RangeTooLargeError when the provider rejects a log range.
 * Chain 46630 (DR-40, checked December 17, 2026): ~192 ms blocks, `safe` lags the head by ~15 minutes, the public
 * endpoint accepts JSON-RPC batches but answers 429 to bursts of a few hundred calls; 20 calls per second held.
 * Chain 4663 (checked December 25, 2026): ~118 ms blocks, `safe` ~11 minutes behind the head, log ranges up to
 * 10,000,000 blocks.
 * Tested locally against anvil and read-only against 46630.
 */
import type { Hex } from '@qeep/db';
import { createPublicClient, http, numberToHex, type PublicClient } from 'viem';
import { RangeTooLargeError, type BlockHeader, type ChainSource, type LogQuery, type RawLog } from './source';

export interface RpcSourceOptions {
  /** Reject ranges larger than this before calling the provider (provider log limits, DR-40). */
  maxLogRange?: number;
  /** Parallel header requests (default 10, or `batch` when batching is on). */
  concurrency?: number;
  /** JSON-RPC batch size for concurrent requests (off when unset). Fast chains need it to keep up. */
  batch?: number;
  /** Client-side cap on JSON-RPC calls per second (off when unset). The public 46630 endpoint returns 429 on bursts. */
  maxRequestsPerSecond?: number;
}

/** HTTP 429 and other rate-limit responses are retried by the loop's backoff, never treated as a range error. */
const isRateLimit = (e: unknown) => (e as { status?: number })?.status === 429 || /429|too many requests|rate limit/i.test(String((e as Error)?.message));

const isTimeout = (e: unknown) => (e as Error)?.name === 'TimeoutError' || (e as { cause?: Error })?.cause?.name === 'TimeoutError';

const RANGE_ERROR = /range|too many (logs|results|blocks)|limit|exceed|more than|10000/i;

export class RpcChainSource implements ChainSource {
  readonly kind = 'rpc' as const;

  constructor(
    readonly chainId: number,
    private readonly client: PublicClient,
    private readonly opts: RpcSourceOptions = {},
  ) {}

  private budgetAt = 0;

  /** Spaces out `calls` JSON-RPC calls so the average stays under maxRequestsPerSecond. */
  private async pace(calls: number): Promise<void> {
    const rps = this.opts.maxRequestsPerSecond;
    if (!rps) return;
    const now = Date.now();
    const start = Math.max(now, this.budgetAt);
    this.budgetAt = start + (calls * 1000) / rps;
    if (start > now) await new Promise((r) => setTimeout(r, start - now));
  }

  /** Connects and refuses to run when the endpoint serves another chain. */
  static async connect(url: string, expectedChainId: number, opts: RpcSourceOptions = {}): Promise<RpcChainSource> {
    const client = createPublicClient({ transport: http(url, { retryCount: 2, retryDelay: 300, batch: opts.batch ? { batchSize: opts.batch } : false }) });
    const actual = await client.getChainId();
    if (actual !== expectedChainId) throw new Error(`RPC serves chain ${actual}, expected ${expectedChainId}`);
    return new RpcChainSource(expectedChainId, client, opts);
  }

  async head(): Promise<number> {
    // viem caches the block number for 4 seconds by default, which would delay new blocks and reorg detection.
    return Number(await this.client.getBlockNumber({ cacheTime: 0 }));
  }

  async safe(): Promise<number | null> {
    try {
      const b = await this.client.getBlock({ blockTag: 'safe' });
      return b?.number == null ? null : Number(b.number);
    } catch (e) {
      if (isRateLimit(e)) throw e; // The tag exists; the loop retries.
      return null;
    }
  }

  async blocks(from: number, to: number): Promise<BlockHeader[]> {
    const out: BlockHeader[] = [];
    const step = this.opts.concurrency ?? this.opts.batch ?? 10;
    for (let n = from; n <= to; n += step) {
      const nums = Array.from({ length: Math.min(step, to - n + 1) }, (_, i) => n + i);
      await this.pace(nums.length);
      const got = await Promise.all(nums.map((b) => this.client.getBlock({ blockNumber: BigInt(b) })));
      for (const b of got)
        out.push({ number: Number(b.number), hash: b.hash!.toLowerCase() as Hex, parentHash: b.parentHash.toLowerCase() as Hex, timestamp: Number(b.timestamp) });
    }
    return out;
  }

  async logs(q: LogQuery): Promise<RawLog[]> {
    if (this.opts.maxLogRange && q.toBlock - q.fromBlock + 1 > this.opts.maxLogRange) throw new RangeTooLargeError(`range ${q.fromBlock}-${q.toBlock}`);
    if (q.address && q.address.length === 0) return [];
    await this.pace(1);
    let raw: { address: string; topics: string[]; data: string; blockNumber: string; blockHash: string; transactionHash: string; logIndex: string; removed?: boolean }[];
    try {
      raw = (await this.client.request({
        method: 'eth_getLogs',
        params: [{ fromBlock: numberToHex(q.fromBlock), toBlock: numberToHex(q.toBlock), address: q.address, topics: q.topics as never }],
      })) as typeof raw;
    } catch (e) {
      // A query that times out is also too large: a flood of logs must shrink the range, not repeat it forever.
      if (!isRateLimit(e) && (isTimeout(e) || RANGE_ERROR.test(String((e as Error).message)))) throw new RangeTooLargeError(String((e as Error).message));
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
