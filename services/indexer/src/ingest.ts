/*
 * Event indexer (ARCHITECTURE.md section 8).
 *
 * Guarantees:
 * - One database transaction per block batch writes block hashes, events, derived rows, checkpoints, and
 *   status. A failure anywhere rolls back everything, so the checkpoint never passes persisted data and
 *   a retry re-processes the same range.
 * - Events are keyed by (chain_id, tx_hash, log_index). Replays and duplicate logs do not create rows or
 *   re-apply derived changes.
 * - Each batch compares the stored checkpoint hash with the chain (parent link or header). On a mismatch the
 *   indexer walks back to the common ancestor, marks later events removed, rebuilds derived rows for the
 *   affected vaults from canonical events, and rewinds the checkpoint, in one transaction.
 * - Confirmation (DR-27): `safe` mode indexes up to the `safe` tag (fallback: head - fallbackDepth); `head` mode
 *   indexes up to head - fallbackDepth for chains whose `safe` tag lags by minutes (Arbitrum Orbit, chain 46630).
 *   In both modes the status row records the real `safe` tag so readers can label newer events unconfirmed.
 * - A transaction-scoped advisory lock keeps one writer per chain.
 */
import { rows, tables, withTx, type Db, type DbHandle, type Hex } from '@qeep/db';
import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import { ERC20_EVENTS, FACTORY_EVENTS, VAULT_EVENTS, topic0 } from './abi';
import { decodeLog, type DecodedEvent, type Stream } from './decode';
import { applyEvent, rebuildVaults } from './derive';
import { RangeTooLargeError, type BlockHeader, type ChainSource, type RawLog } from './source';

const { indexedBlock, indexerCheckpoint, indexerStatus, vault, vaultEvent } = tables;

export const STREAMS: Stream[] = ['factory', 'vaults', 'erc20_in'];
export const REORG_WINDOW = 256;
/** Token deposits stored per vault and day. Anyone can emit `Transfer` logs that name a vault; balances come from the chain. */
export const MAX_TRANSFERS_PER_DAY = 100;
/** Steps without a range error before a reduced batch size doubles again. */
const GROW_AFTER = 20;
const LOCK_NAMESPACE = 0x51ee9; // "QEEP" indexer advisory lock namespace.

export interface IndexerConfig {
  chainId: number;
  factory: Hex;
  /** First block to index when no checkpoint exists (factory deployment block). */
  startBlock: number;
  batchSize?: number;
  /** Used when the source has no `safe` tag, and as the head distance in `head` mode (DR-27). */
  fallbackDepth?: number;
  /** `safe` (default) or `head` (index near the head; reorg detection still applies). */
  confirmation?: 'safe' | 'head';
  /** Stored block hashes for reorg detection (default 256). Use more blocks in `head` mode. */
  reorgWindow?: number;
  /**
   * Sparse reads (0 or unset = off): logs for a whole range, and headers only for blocks that carry an event
   * plus the last block of the range. Every fetched header is checked against its logs, and the checkpoint block
   * is re-checked at the end of the step. Blocks at or below the `safe` tag are posted to L1 and cannot reorg, so
   * a step covers up to this many of them; above `safe` a step covers up to `batchSize` blocks, which keeps enough
   * stored hashes to find the common ancestor after a reorg.
   */
  catchUpBatch?: number;
  /** Test hook: called inside the batch transaction after events are written, before the checkpoint. */
  faultHook?: (stage: 'after-events') => void | Promise<void>;
  log?: (msg: string) => void;
}

export type RunResult =
  | { kind: 'idle'; indexedTo: number | null; head: number; safe: number }
  | { kind: 'batch'; from: number; to: number; inserted: number; duplicates: number; caughtUp: boolean }
  | { kind: 'reorg'; ancestor: number; removedEvents: number; rebuiltVaults: number };

export class InconsistentSourceError extends Error {}
export class DeepReorgError extends Error {}

const lc = (v: string) => v.toLowerCase() as Hex;
const padTopic = (addr: string) => `0x${addr.slice(2).toLowerCase().padStart(64, '0')}` as Hex;

export class Indexer {
  private readonly maxBatchSize: number;
  private batchSize: number;
  private catchUpBatch: number;
  private goodSteps = 0;
  constructor(
    private h: DbHandle,
    private src: ChainSource,
    private cfg: IndexerConfig,
  ) {
    if (src.chainId !== cfg.chainId) throw new Error(`Source chain ${src.chainId} does not match config chain ${cfg.chainId}`);
    this.batchSize = this.maxBatchSize = cfg.batchSize ?? 500;
    this.catchUpBatch = cfg.catchUpBatch ?? 0;
  }

  private log(msg: string) {
    (this.cfg.log ?? (() => {}))(`[indexer ${this.cfg.chainId}] ${msg}`);
  }

  private async lock(tx: Db) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_NAMESPACE}, ${this.cfg.chainId})`);
  }

  async checkpoint(tx?: Db): Promise<{ block: number; hash: string } | null> {
    const read = async (q: Db) => {
      const [r] = await q
        .select()
        .from(indexerCheckpoint)
        .where(and(eq(indexerCheckpoint.chainId, this.cfg.chainId), eq(indexerCheckpoint.stream, 'factory')));
      return r ? { block: r.blockNumber, hash: r.blockHash } : null;
    };
    return tx ? read(tx) : withTx(this.h, read, { readOnly: true });
  }

  private async writeStatus(tx: Db, head: number, safe: number, indexed: BlockHeader | { number: number; hash: string; timestamp: Date } | null) {
    const values = {
      chainId: this.cfg.chainId,
      sourceKind: this.src.kind,
      headBlock: head,
      safeBlock: safe,
      indexedBlock: indexed?.number ?? null,
      indexedBlockHash: indexed?.hash ?? null,
      indexedBlockTime: indexed ? (indexed.timestamp instanceof Date ? indexed.timestamp : new Date(indexed.timestamp * 1000)) : null,
      updatedAt: new Date(),
    };
    const { chainId: _c, ...set } = values;
    await tx.insert(indexerStatus).values(values).onConflictDoUpdate({ target: indexerStatus.chainId, set });
  }

  /** Processes at most one batch (or one reorg). Call repeatedly; see runUntilIdle. */
  async runOnce(): Promise<RunResult> {
    const head = await this.src.head();
    const byDepth = Math.max(0, head - (this.cfg.fallbackDepth ?? 20));
    const safe = Math.min(head, (await this.src.safe()) ?? byDepth);
    const target = this.cfg.confirmation === 'head' ? byDepth : safe;
    const cp = await this.checkpoint();
    const from = cp ? cp.block + 1 : this.cfg.startBlock;

    if (from > target) {
      await withTx(this.h, async (tx) => {
        await this.lock(tx);
        const [b] = cp ? await tx.select().from(indexedBlock).where(and(eq(indexedBlock.chainId, this.cfg.chainId), eq(indexedBlock.number, cp.block))) : [];
        await this.writeStatus(tx, head, safe, b ? { number: b.number, hash: b.hash, timestamp: b.timestamp } : null);
      });
      return { kind: 'idle', indexedTo: cp?.block ?? null, head, safe };
    }

    // Sparse steps cost a handful of calls whatever the block time, so one failed call cannot hold back a long batch.
    const sparse = this.catchUpBatch > 0;
    const catchUp = sparse && from <= safe;
    const to = catchUp ? Math.min(safe, target, from + this.catchUpBatch - 1) : Math.min(target, from + this.batchSize - 1);
    let headers: BlockHeader[];
    let decoded: DecodedEvent[];
    try {
      if (sparse) {
        decoded = await this.fetchEvents(from, to, null);
        headers = await this.sparseHeaders([...new Set([...decoded.map((e) => e.log.blockNumber), to])].sort((a, b) => a - b));
        const hashes = new Map(headers.map((b) => [b.number, b.hash]));
        for (const e of decoded)
          if (hashes.get(e.log.blockNumber) !== e.log.blockHash)
            throw new InconsistentSourceError(`Log in block ${e.log.blockNumber} has a non-canonical block hash`);
        // Last, so that a reorg below the checkpoint during the reads above is caught here and not skipped.
        if (cp) {
          const [b] = await this.src.blocks(cp.block, cp.block);
          if (!b || b.hash !== cp.hash) return this.handleReorg(cp.block, head, safe);
        }
      } else {
        headers = await this.src.blocks(from, to);
        this.checkLinkage(headers, from, to);
        if (cp && headers[0].parentHash !== cp.hash) return this.handleReorg(cp.block, head, safe);
        decoded = await this.fetchEvents(from, to, headers);
      }
    } catch (err) {
      if (err instanceof RangeTooLargeError) {
        if (catchUp) {
          this.catchUpBatch = Math.max(1, Math.floor(this.catchUpBatch / 2));
          this.log(`range too large, catch-up range now ${this.catchUpBatch}`);
        } else if (this.batchSize > 1) {
          this.batchSize = Math.max(1, Math.floor(this.batchSize / 2));
          this.goodSteps = 0;
          this.log(`range too large, batch size now ${this.batchSize}`);
        }
      }
      throw err;
    }

    // One burst of logs must not leave the indexer with small steps for good.
    if (this.batchSize < this.maxBatchSize && ++this.goodSteps >= GROW_AFTER) {
      this.batchSize = Math.min(this.maxBatchSize, this.batchSize * 2);
      this.goodSteps = 0;
    }

    const last = headers[headers.length - 1];
    return withTx(this.h, async (tx) => {
      await this.lock(tx);
      const now = await this.checkpoint(tx);
      if ((now?.block ?? null) !== (cp?.block ?? null)) throw new InconsistentSourceError('Checkpoint moved during the batch; another writer is active.');

      await tx
        .insert(indexedBlock)
        .values(headers.map((b) => ({ chainId: this.cfg.chainId, number: b.number, hash: lc(b.hash), parentHash: lc(b.parentHash), timestamp: new Date(b.timestamp * 1000) })))
        .onConflictDoUpdate({
          target: [indexedBlock.chainId, indexedBlock.number],
          set: { hash: sql`excluded.hash`, parentHash: sql`excluded.parent_hash`, timestamp: sql`excluded.timestamp` },
        });

      const times = new Map(headers.map((b) => [b.number, new Date(b.timestamp * 1000)]));
      let inserted = 0;
      let duplicates = 0;
      for (const ev of decoded) {
        const stored = {
          chainId: this.cfg.chainId,
          stream: ev.stream,
          blockNumber: ev.log.blockNumber,
          blockHash: lc(ev.log.blockHash),
          blockTime: times.get(ev.log.blockNumber)!,
          txHash: lc(ev.log.transactionHash),
          logIndex: ev.log.logIndex,
          address: lc(ev.log.address),
          vault: lc(ev.vault),
          name: ev.name,
          args: ev.args,
        };
        // New rows are inserted; a row previously marked removed by a reorg is reinstated with a new seq;
        // a canonical duplicate is left untouched and not re-applied.
        const res = await rows<{ seq: number }>(
          tx,
          sql`INSERT INTO vault_event (chain_id, stream, block_number, block_hash, block_time, tx_hash, log_index, address, vault, name, args)
              VALUES (${stored.chainId}, ${stored.stream}, ${stored.blockNumber}, ${stored.blockHash}, ${stored.blockTime.toISOString()}::timestamptz,
                      ${stored.txHash}, ${stored.logIndex}, ${stored.address}, ${stored.vault}, ${stored.name}, ${JSON.stringify(stored.args)}::jsonb)
              ON CONFLICT (chain_id, tx_hash, log_index) DO UPDATE SET
                stream = excluded.stream, block_number = excluded.block_number, block_hash = excluded.block_hash,
                block_time = excluded.block_time, address = excluded.address, vault = excluded.vault, name = excluded.name,
                args = excluded.args, removed = false, seq = nextval(pg_get_serial_sequence('vault_event', 'seq'))
              WHERE vault_event.removed
              RETURNING seq`,
        );
        if (!res.length) {
          duplicates++;
          continue;
        }
        inserted++;
        await applyEvent(tx, stored);
      }

      await this.cfg.faultHook?.('after-events');

      await tx.delete(indexedBlock).where(and(eq(indexedBlock.chainId, this.cfg.chainId), lt(indexedBlock.number, last.number - (this.cfg.reorgWindow ?? REORG_WINDOW) + 1)));
      for (const stream of STREAMS)
        await tx
          .insert(indexerCheckpoint)
          .values({ chainId: this.cfg.chainId, stream, blockNumber: last.number, blockHash: lc(last.hash), updatedAt: new Date() })
          .onConflictDoUpdate({
            target: [indexerCheckpoint.chainId, indexerCheckpoint.stream],
            set: { blockNumber: last.number, blockHash: lc(last.hash), updatedAt: new Date() },
          });
      await this.writeStatus(tx, head, safe, last);
      this.log(`indexed ${from}..${to}${catchUp ? ' (catch-up)' : ''}: ${inserted} new, ${duplicates} duplicate`);
      return { kind: 'batch', from, to, inserted, duplicates, caughtUp: to === target } as const;
    });
  }

  /** Runs until the indexer reaches its target block (safe tag or head - depth). Returns every step for inspection. */
  async runUntilIdle(maxSteps = 10_000): Promise<RunResult[]> {
    const out: RunResult[] = [];
    for (let i = 0; i < maxSteps; i++) {
      const r = await this.runOnce();
      out.push(r);
      if (r.kind === 'idle') return out;
    }
    throw new Error('runUntilIdle: step limit reached');
  }

  private checkLinkage(headers: BlockHeader[], from: number, to: number) {
    if (headers.length !== to - from + 1) throw new InconsistentSourceError(`Expected ${to - from + 1} headers, got ${headers.length}`);
    headers.forEach((b, i) => {
      if (b.number !== from + i) throw new InconsistentSourceError(`Header ${i} has number ${b.number}`);
      if (i > 0 && b.parentHash !== headers[i - 1].hash) throw new InconsistentSourceError(`Block ${b.number} does not link to ${b.number - 1}`);
    });
  }

  /** Headers for the given block numbers (ascending), fetched a few at a time. */
  private async sparseHeaders(numbers: number[]): Promise<BlockHeader[]> {
    const out: BlockHeader[] = [];
    for (let i = 0; i < numbers.length; i += 10) {
      const chunk = await Promise.all(numbers.slice(i, i + 10).map((n) => this.src.blocks(n, n)));
      chunk.forEach((list, j) => {
        if (list.length !== 1 || list[0].number !== numbers[i + j]) throw new InconsistentSourceError(`Missing header ${numbers[i + j]}`);
        out.push(list[0]);
      });
    }
    return out;
  }

  /** headers = null: the caller checks log block hashes after fetching the headers it needs (catch-up). */
  private async fetchEvents(from: number, to: number, headers: BlockHeader[] | null): Promise<DecodedEvent[]> {
    const hashes = headers ? new Map(headers.map((b) => [b.number, b.hash])) : null;
    const check = (l: RawLog) => {
      if (hashes && hashes.get(l.blockNumber) !== l.blockHash) throw new InconsistentSourceError(`Log in block ${l.blockNumber} has a non-canonical block hash`);
      return l;
    };
    const decodeAll = (stream: Stream, list: RawLog[]) =>
      list.map(check).map((l) => decodeLog(stream, l)).filter((e): e is DecodedEvent => e !== null);

    const factoryEvents = decodeAll(
      'factory',
      await this.src.logs({ fromBlock: from, toBlock: to, address: [this.cfg.factory], topics: [topic0(FACTORY_EVENTS)] }),
    );
    const known = await withTx(
      this.h,
      async (tx) => (await tx.select({ a: vault.address }).from(vault).where(eq(vault.chainId, this.cfg.chainId))).map((r) => r.a as Hex),
      { readOnly: true },
    );
    const vaults = [...new Set([...known, ...factoryEvents.map((e) => e.vault as Hex)])];
    const vaultEvents = vaults.length
      ? decodeAll('vaults', await this.src.logs({ fromBlock: from, toBlock: to, address: vaults, topics: [topic0(VAULT_EVENTS)] }))
      : [];
    const deposits = vaults.length
      ? await this.limitTransfers(decodeAll('erc20_in', await this.transferLogs(from, to, vaults)))
      : [];
    return [...factoryEvents, ...vaultEvents, ...deposits].sort((a, b) => a.log.blockNumber - b.log.blockNumber || a.log.logIndex - b.log.logIndex);
  }

  /** Token deposits are activity only, so a flood of them near the head is skipped instead of holding back vault events. */
  private async transferLogs(from: number, to: number, vaults: Hex[]): Promise<RawLog[]> {
    try {
      return await this.src.logs({ fromBlock: from, toBlock: to, topics: [topic0(ERC20_EVENTS), null, vaults.map(padTopic)] });
    } catch (err) {
      if (!(err instanceof RangeTooLargeError) || to - from >= this.maxBatchSize) throw err;
      this.log(`too many token transfers in ${from}..${to}, skipped`);
      return [];
    }
  }

  /** Keeps at most MAX_TRANSFERS_PER_DAY transfers per vault, so spam cannot fill the database. */
  private async limitTransfers(events: DecodedEvent[]): Promise<DecodedEvent[]> {
    if (!events.length) return events;
    const vaults = [...new Set(events.map((e) => e.vault))];
    const stored = await withTx(
      this.h,
      (tx) =>
        tx
          .select({ vault: vaultEvent.vault, n: sql<number>`count(*)::int` })
          .from(vaultEvent)
          .where(and(eq(vaultEvent.chainId, this.cfg.chainId), inArray(vaultEvent.vault, vaults), eq(vaultEvent.name, 'Transfer'), eq(vaultEvent.removed, false), sql`${vaultEvent.blockTime} > now() - interval '1 day'`))
          .groupBy(vaultEvent.vault),
      { readOnly: true },
    );
    const count = new Map(stored.map((r) => [r.vault, Number(r.n)]));
    return events.filter((e) => {
      const n = (count.get(e.vault) ?? 0) + 1;
      count.set(e.vault, n);
      return n <= MAX_TRANSFERS_PER_DAY;
    });
  }

  private async handleReorg(checkpointBlock: number, head: number, safe: number): Promise<RunResult> {
    const stored = await withTx(
      this.h,
      (tx) =>
        tx
          .select()
          .from(indexedBlock)
          .where(and(eq(indexedBlock.chainId, this.cfg.chainId), sql`${indexedBlock.number} <= ${checkpointBlock}`))
          .orderBy(sql`${indexedBlock.number} DESC`),
      { readOnly: true },
    );
    let ancestor: (typeof stored)[number] | null = null;
    for (const b of stored) {
      const [canonical] = await this.src.blocks(b.number, b.number);
      if (canonical && canonical.hash === b.hash) {
        ancestor = b;
        break;
      }
    }
    if (!ancestor) throw new DeepReorgError(`Reorg deeper than the stored window below block ${checkpointBlock}. Run a full rebuild.`);
    const anc = ancestor;

    return withTx(this.h, async (tx) => {
      await this.lock(tx);
      const affected = (
        await tx
          .selectDistinct({ v: vaultEvent.vault })
          .from(vaultEvent)
          .where(and(eq(vaultEvent.chainId, this.cfg.chainId), gt(vaultEvent.blockNumber, anc.number), eq(vaultEvent.removed, false)))
      ).map((r) => r.v);
      const removed = await tx
        .update(vaultEvent)
        .set({ removed: true })
        .where(and(eq(vaultEvent.chainId, this.cfg.chainId), gt(vaultEvent.blockNumber, anc.number), eq(vaultEvent.removed, false)))
        .returning({ seq: vaultEvent.seq });
      await tx.delete(indexedBlock).where(and(eq(indexedBlock.chainId, this.cfg.chainId), gt(indexedBlock.number, anc.number)));
      await rebuildVaults(tx, this.cfg.chainId, affected);
      for (const stream of STREAMS)
        await tx
          .update(indexerCheckpoint)
          .set({ blockNumber: anc.number, blockHash: anc.hash, updatedAt: new Date() })
          .where(and(eq(indexerCheckpoint.chainId, this.cfg.chainId), eq(indexerCheckpoint.stream, stream)));
      await this.writeStatus(tx, head, safe, { number: anc.number, hash: anc.hash, timestamp: anc.timestamp });
      this.log(`reorg: common ancestor ${anc.number}, ${removed.length} events removed, ${affected.length} vaults rebuilt`);
      return { kind: 'reorg', ancestor: anc.number, removedEvents: removed.length, rebuiltVaults: affected.length } as const;
    });
  }
}
