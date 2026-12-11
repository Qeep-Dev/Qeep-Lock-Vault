/*
 * In-memory chain for tests and local seeding. Events are ABI-encoded into raw logs with the same
 * compiled ABI (@qeep/abi) the decoder uses, so tests exercise the encode/decode path end to end.
 * Supports reorgs, a missing `safe` tag, duplicate logs, range limits, and injected RPC failures.
 * Fixture results are not evidence of testnet integration.
 */
import { encodeAbiParameters, encodeEventTopics, keccak256, toHex, type Abi, type AbiEvent } from 'viem';
import type { Hex } from '@qeep/db';
import { ERC20_EVENTS, FACTORY_EVENTS, VAULT_EVENTS } from './abi';
import { RangeTooLargeError, type BlockHeader, type ChainSource, type LogQuery, type RawLog } from './source';

export interface FixtureEvent {
  /** Emitting contract. */
  contract: Hex;
  event: string;
  args: Record<string, unknown>;
  /** Optional explicit tx hash; otherwise derived from the fork tag, block, and position. */
  tx?: Hex;
}

const ALL_ABI = [...FACTORY_EVENTS, ...VAULT_EVENTS, ...ERC20_EVENTS] as Abi;
const ZERO_HASH = `0x${'00'.repeat(32)}` as Hex;

function encodeLog(e: FixtureEvent): { topics: Hex[]; data: Hex } {
  const def = (ALL_ABI as AbiEvent[]).find((x) => x.type === 'event' && x.name === e.event);
  if (!def) throw new Error(`Unknown fixture event ${e.event}`);
  const topics = encodeEventTopics({ abi: [def], eventName: e.event, args: e.args } as never) as Hex[];
  const nonIndexed = def.inputs.filter((i) => !i.indexed);
  const data = encodeAbiParameters(nonIndexed, nonIndexed.map((i) => e.args[i.name!]) as never) as Hex;
  return { topics, data };
}

const topicMatches = (filter: Hex | Hex[] | null | undefined, value: Hex | undefined) => {
  if (filter === null || filter === undefined) return true;
  if (!value) return false;
  return Array.isArray(filter) ? filter.map((f) => f.toLowerCase()).includes(value.toLowerCase()) : filter.toLowerCase() === value.toLowerCase();
};

export class FixtureChain implements ChainSource {
  readonly kind = 'fixture' as const;
  private headers: BlockHeader[] = [];
  private logsByBlock = new Map<number, RawLog[]>();
  private failures: { method: keyof ChainSource; error: Error }[] = [];
  /** Blocks behind head that count as safe. */
  safeDepth = 0;
  /** When false, safe() returns null and the indexer falls back to head - fallbackDepth. */
  supportsSafeTag = true;
  /** When true, every log is returned twice (simulates a misbehaving provider). */
  duplicateLogs = false;
  /** Maximum block span per logs() call; larger ranges throw RangeTooLargeError. */
  maxLogRange = Infinity;
  calls = { logs: 0, blocks: 0 };

  constructor(
    readonly chainId: number,
    private opts: { genesisTime: number; blockTime: number } = { genesisTime: 1_796_083_200, blockTime: 12 },
  ) {
    this.headers.push({ number: 0, hash: this.blockHash(0, 'genesis'), parentHash: ZERO_HASH, timestamp: opts.genesisTime });
  }

  private blockHash(n: number, tag: string): Hex {
    return keccak256(toHex(`${this.chainId}:${n}:${tag}`));
  }

  get headNumber() {
    return this.headers[this.headers.length - 1].number;
  }

  timeOf(n: number) {
    return this.opts.genesisTime + n * this.opts.blockTime;
  }

  /** Appends one block containing the given events. Returns its number. */
  mine(events: FixtureEvent[] = [], tag = 'main'): number {
    const parent = this.headers[this.headers.length - 1];
    const n = parent.number + 1;
    const hash = this.blockHash(n, tag);
    this.headers.push({ number: n, hash, parentHash: parent.hash, timestamp: this.timeOf(n) });
    this.logsByBlock.set(
      n,
      events.map((e, i) => {
        const { topics, data } = encodeLog(e);
        return {
          address: e.contract.toLowerCase() as Hex,
          topics,
          data,
          blockNumber: n,
          blockHash: hash,
          transactionHash: e.tx ?? keccak256(toHex(`${tag}:${n}:tx${i}`)),
          logIndex: i,
        };
      }),
    );
    return n;
  }

  mineEmpty(count: number, tag = 'main') {
    for (let i = 0; i < count; i++) this.mine([], tag);
  }

  /** Drops the newest `depth` blocks; mine new ones with a different tag to build the competing branch. */
  rollback(depth: number) {
    for (let i = 0; i < depth; i++) {
      const b = this.headers.pop()!;
      this.logsByBlock.delete(b.number);
    }
  }

  /** The next call to `method` throws `error`. */
  failNext(method: keyof ChainSource, error = new Error('fixture RPC failure')) {
    this.failures.push({ method, error });
  }

  private maybeFail(method: keyof ChainSource) {
    const i = this.failures.findIndex((f) => f.method === method);
    if (i >= 0) throw this.failures.splice(i, 1)[0].error;
  }

  async head() {
    this.maybeFail('head');
    return this.headNumber;
  }

  async safe() {
    this.maybeFail('safe');
    return this.supportsSafeTag ? Math.max(0, this.headNumber - this.safeDepth) : null;
  }

  async blocks(from: number, to: number) {
    this.maybeFail('blocks');
    this.calls.blocks++;
    return this.headers.filter((b) => b.number >= from && b.number <= to).map((b) => ({ ...b }));
  }

  async logs(q: LogQuery) {
    this.maybeFail('logs');
    this.calls.logs++;
    if (q.toBlock - q.fromBlock + 1 > this.maxLogRange) throw new RangeTooLargeError(`range ${q.fromBlock}..${q.toBlock} too large`);
    const addresses = q.address?.map((a) => a.toLowerCase());
    const out: RawLog[] = [];
    for (let n = q.fromBlock; n <= q.toBlock; n++) {
      for (const l of this.logsByBlock.get(n) ?? []) {
        if (addresses && !addresses.includes(l.address)) continue;
        if (!(q.topics ?? []).every((f, i) => topicMatches(f, l.topics[i]))) continue;
        out.push({ ...l });
        if (this.duplicateLogs) out.push({ ...l });
      }
    }
    return out;
  }
}
