import { getVault, tables, withTx, type DbHandle } from '@qeep/db';
import { createTestDb } from '@qeep/db/testing';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_2,
  CANCEL_ONLY,
  DEST_1,
  DEST_2,
  ETH,
  INDEXER_CONFIG,
  ONE_ETH,
  ROOT_1,
  TK_BOT,
  TK_HUMAN,
  TK_NEW,
  VAULT_A,
  VAULT_B,
  VIA,
  basicLifecycle,
  ev,
  newChain,
} from '../fixtures/scenarios';
import { DeepReorgError, Indexer, InconsistentSourceError, rebuildChain, MAX_TRANSFERS_PER_DAY, RangeTooLargeError, backoffMs, runLoop } from '../src/index';

const handles: DbHandle[] = [];
async function db() {
  const h = await createTestDb();
  handles.push(h);
  return h;
}
afterEach(async () => {
  while (handles.length) await handles.pop()!.close();
});

/** Everything derived plus canonical events, in a stable order, without ingest-order sequence numbers. */
async function snapshot(h: DbHandle) {
  return withTx(
    h,
    async (tx) => {
      const t = tables;
      const events = (await tx.select().from(t.vaultEvent).where(eq(t.vaultEvent.removed, false)).orderBy(asc(t.vaultEvent.blockNumber), asc(t.vaultEvent.logIndex))).map(
        ({ seq: _s, ...r }) => r,
      );
      return {
        vaults: await tx.select().from(t.vault).orderBy(asc(t.vault.address)),
        timekeepers: await tx.select().from(t.vaultTimekeeper).orderBy(asc(t.vaultTimekeeper.vault), asc(t.vaultTimekeeper.address)),
        requests: await tx.select().from(t.withdrawalRequest).orderBy(asc(t.withdrawalRequest.vault), asc(t.withdrawalRequest.requestId)),
        changes: await tx.select().from(t.pendingChange).orderBy(asc(t.pendingChange.vault), asc(t.pendingChange.queuedBlock), asc(t.pendingChange.queuedLogIndex)),
        events,
      };
    },
    { readOnly: true },
  );
}

/**
 * Indexes a chain into a fresh database, returns its snapshot, and closes it. Tests keep one live test
 * database at a time because on Supabase every test database is the same schema, qeep_test (DR-30).
 */
async function referenceSnapshot(chain: ReturnType<typeof newChain>) {
  const ref = await createTestDb();
  try {
    await new Indexer(ref, chain, INDEXER_CONFIG).runUntilIdle();
    return await snapshot(ref);
  } finally {
    await ref.close();
  }
}

const counts = async (h: DbHandle) => {
  const s = await snapshot(h);
  const all = await withTx(h, (tx) => tx.select().from(tables.vaultEvent));
  return { events: all.length, canonical: s.events.length, requests: s.requests.length, vaults: s.vaults.length };
};

describe('ingestion of the basic lifecycle', () => {
  it('builds the expected read model', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain());
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, batchSize: 4 });
    const steps = await ix.runUntilIdle();
    expect(steps.filter((s) => s.kind === 'batch').length).toBe(Math.ceil(chain.headNumber / 4));
    const s = await snapshot(h);

    const a = s.vaults.find((v) => v.address === VAULT_A)!;
    expect(a).toMatchObject({ root: ROOT_1, backup: BACKUP_2, cancelAddr: CANCEL_ONLY, defaultDripS: 86400, requestEpoch: 1, leavesUsed: 6 });
    expect(s.vaults.filter((v) => v.root === ROOT_1).map((v) => v.address).sort()).toEqual([VAULT_A, VAULT_B]);

    const req = (vault: string, id: string) => s.requests.find((r) => r.vault === vault && r.requestId === id)!;
    expect(req(VAULT_A, '1')).toMatchObject({ status: 'executed', closedVia: 'execute', extensionCount: 1, flaggedBy: TK_HUMAN, amount: ONE_ETH.toString() });
    expect(req(VAULT_A, '2')).toMatchObject({ status: 'cancelled', closedVia: 'cancel_addr', closedBy: CANCEL_ONLY });
    expect(req(VAULT_A, '3')).toMatchObject({ status: 'cancelled', closedVia: 'spill', asset: ETH, toAddr: DEST_1 });
    expect(req(VAULT_A, '4')).toMatchObject({ status: 'cancelled', closedVia: 'spill' });
    expect(req(VAULT_B, '1')).toMatchObject({ status: 'pending', toAddr: DEST_2 });

    expect(s.changes.map((c) => [c.kind, c.status])).toEqual([
      ['BACKUP', 'applied'],
      ['TK_ADD', 'pending'],
    ]);
    expect(s.timekeepers.filter((t) => t.vault === VAULT_A && t.active).map((t) => t.address).sort()).toEqual([TK_HUMAN, TK_BOT].sort());
    expect(s.timekeepers.some((t) => t.address === TK_NEW)).toBe(false);

    const deposit = s.events.find((e) => e.name === 'Transfer')!;
    expect(deposit).toMatchObject({ stream: 'erc20_in', vault: VAULT_A, args: { value: '1000000' } });

    const [status] = await withTx(h, (tx) => tx.select().from(tables.indexerStatus));
    expect(status).toMatchObject({ sourceKind: 'fixture', indexedBlock: chain.headNumber, headBlock: chain.headNumber });
  });

  it('applies a queued timekeeper addition once ChangeApplied is emitted', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain(), 0);
    chain.mine([ev.changeApplied(VAULT_A, 2)]);
    await new Indexer(h, chain, INDEXER_CONFIG).runUntilIdle();
    const s = await snapshot(h);
    expect(s.timekeepers.find((t) => t.address === TK_NEW)).toMatchObject({ active: true, vault: VAULT_A });
  });

  it('the vault view applies a due change before ChangeApplied is emitted (DR-21 lazy application)', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain(), 0);
    await new Indexer(h, chain, INDEXER_CONFIG).runUntilIdle();
    const effectiveAt = (chain.timeOf(9) + 3600) * 1000;
    const before = await withTx(h, (tx) => getVault(tx, chain.chainId, VAULT_A, new Date(effectiveAt - 1000)), { readOnly: true });
    const after = await withTx(h, (tx) => getVault(tx, chain.chainId, VAULT_A, new Date(effectiveAt)), { readOnly: true });
    expect(before!.timekeepers).not.toContain(TK_NEW);
    expect(before!.appliedDueChanges).toEqual([]);
    expect(after!.timekeepers).toContain(TK_NEW);
    expect(after!.appliedDueChanges).toEqual(['TK_ADD']);
    expect(after!.pendingChanges).toBe(before!.pendingChanges - 1);
    expect(after!.backup).toBe(BACKUP_2); // already applied through ChangeApplied
  });
});

describe('deduplication and replay', () => {
  it('ignores duplicate logs returned by the source', async () => {
    const expected = await referenceSnapshot(basicLifecycle(newChain()));
    const h2 = await db();
    const dup = basicLifecycle(newChain());
    dup.duplicateLogs = true;
    const steps = await new Indexer(h2, dup, INDEXER_CONFIG).runUntilIdle();
    expect(steps.reduce((n, s) => n + (s.kind === 'batch' ? s.duplicates : 0), 0)).toBeGreaterThan(0);
    expect(await snapshot(h2)).toEqual(expected);
  });

  it('replaying an already indexed range adds no rows and changes no derived state', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain());
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, batchSize: 5 });
    await ix.runUntilIdle();
    const before = await snapshot(h);
    const beforeCounts = await counts(h);

    // Operator rewinds the checkpoint to block 2 (the hash of block 2 is still in the reorg window).
    await withTx(h, async (tx) => {
      const [b2] = await tx.select().from(tables.indexedBlock).where(eq(tables.indexedBlock.number, 2));
      await tx.update(tables.indexerCheckpoint).set({ blockNumber: 2, blockHash: b2.hash });
    });
    const steps = await ix.runUntilIdle();
    const batches = steps.filter((s) => s.kind === 'batch');
    expect(batches.reduce((n, s) => n + (s.kind === 'batch' ? s.inserted : 0), 0)).toBe(0);
    expect(batches.reduce((n, s) => n + (s.kind === 'batch' ? s.duplicates : 0), 0)).toBeGreaterThan(0);
    expect(await counts(h)).toEqual(beforeCounts);
    expect(await snapshot(h)).toEqual(before);
  });
});

describe('interrupted writes and restarts', () => {
  it('rolls back a failed batch completely, keeps the checkpoint behind, and retries cleanly', async () => {
    const chain = basicLifecycle(newChain());
    const expected = await referenceSnapshot(chain);
    const h = await db();

    let fail = 2; // Fail the second batch after its events were written.
    let batch = 0;
    const ix = new Indexer(h, chain, {
      ...INDEXER_CONFIG,
      batchSize: 6,
      faultHook: () => {
        batch++;
        if (batch === fail) throw new Error('simulated crash before checkpoint');
      },
    });
    expect((await ix.runOnce()).kind).toBe('batch');
    const cpAfterFirst = await ix.checkpoint();
    const countsAfterFirst = await counts(h);
    await expect(ix.runOnce()).rejects.toThrow('simulated crash');
    expect(await ix.checkpoint()).toEqual(cpAfterFirst);
    expect(await counts(h)).toEqual(countsAfterFirst);

    fail = -1;
    await ix.runUntilIdle();
    expect(await snapshot(h)).toEqual(expected);
  });

  it('resumes from the checkpoint after a restart without re-reading earlier blocks', async () => {
    const chain = basicLifecycle(newChain());
    const expected = await referenceSnapshot(chain);
    const h = await db();

    const first = new Indexer(h, chain, { ...INDEXER_CONFIG, batchSize: 5 });
    await first.runOnce();
    await first.runOnce();
    const cp = await first.checkpoint();
    expect(cp?.block).toBe(10);

    const fetched: number[] = [];
    const spy = Object.create(chain) as typeof chain;
    spy.blocks = async (from: number, to: number) => {
      fetched.push(from);
      return chain.blocks(from, to);
    };
    spy.logs = (q) => chain.logs(q);
    const restarted = new Indexer(h, spy, { ...INDEXER_CONFIG, batchSize: 5 });
    await restarted.runUntilIdle();
    expect(Math.min(...fetched)).toBe(11);
    expect(await snapshot(h)).toEqual(expected);
  });

  it('a source failure leaves no partial state and the next run succeeds', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain());
    const ix = new Indexer(h, chain, INDEXER_CONFIG);
    chain.failNext('logs');
    await expect(ix.runOnce()).rejects.toThrow('fixture RPC failure');
    expect(await ix.checkpoint()).toBeNull();
    await ix.runUntilIdle();
    expect((await counts(h)).requests).toBe(5);
  });

  it('halves the batch when the source rejects a large log range', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain());
    chain.maxLogRange = 3;
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, batchSize: 16 });
    let errors = 0;
    for (let i = 0; i < 50; i++) {
      try {
        if ((await ix.runOnce()).kind === 'idle') break;
      } catch (err) {
        expect(err).toBeInstanceOf(RangeTooLargeError);
        errors++;
      }
    }
    expect(errors).toBe(3); // 16 -> 8 -> 4 -> 2
    expect((await counts(h)).requests).toBe(5);
  });

  it('a flood of token transfers cannot hold back vault events or fill the database', async () => {
    const h = await db();
    const chain = newChain();
    chain.mine([ev.vaultCreated(VAULT_A, ROOT_1)]);
    chain.mine([...Array.from({ length: MAX_TRANSFERS_PER_DAY + 50 }, () => ev.tokenIn(VAULT_A, 1n)), ev.request(VAULT_A, 1n, ETH, DEST_1, ONE_ETH, 9_999_999_999n)]);
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, catchUpBatch: 1000 });
    await ix.runUntilIdle();
    const all = (await snapshot(h)).events;
    expect(all.filter((e) => e.name === 'Transfer')).toHaveLength(MAX_TRANSFERS_PER_DAY);
    expect((await snapshot(h)).requests).toHaveLength(1);

    // The provider refuses the transfer query because the result is too large.
    chain.mine([ev.tokenIn(VAULT_A, 1n), ev.request(VAULT_A, 2n, ETH, DEST_1, ONE_ETH, 9_999_999_999n)]);
    const logs = chain.logs.bind(chain);
    chain.logs = async (q) => {
      if (!q.address) throw new RangeTooLargeError('query returned more than 10000 results');
      return logs(q);
    };
    await ix.runUntilIdle();
    expect((await snapshot(h)).requests).toHaveLength(2);
  });

  it('returns to full batches after a burst of logs is over', async () => {
    const h = await db();
    const chain = newChain();
    chain.mineEmpty(120);
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, batchSize: 4 });
    chain.maxLogRange = 1;
    await expect(ix.runOnce()).rejects.toBeInstanceOf(RangeTooLargeError);
    await expect(ix.runOnce()).rejects.toBeInstanceOf(RangeTooLargeError);
    chain.maxLogRange = Infinity;
    const sizes = (await ix.runUntilIdle()).flatMap((s) => (s.kind === 'batch' ? [s.to - s.from + 1] : []));
    expect(sizes[0]).toBe(1);
    expect(Math.max(...sizes)).toBe(4);
  });

  it('rejects a source whose logs do not belong to the fetched blocks', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain());
    const bad = Object.create(chain) as typeof chain;
    bad.blocks = (f: number, t: number) => chain.blocks(f, t);
    bad.logs = async (q) => (await chain.logs(q)).map((l) => ({ ...l, blockHash: `0x${'ee'.repeat(32)}` as const }));
    await expect(new Indexer(h, bad, INDEXER_CONFIG).runOnce()).rejects.toBeInstanceOf(InconsistentSourceError);
    expect(await new Indexer(h, chain, INDEXER_CONFIG).checkpoint()).toBeNull();
  });

  it('the loop waits between polls once a batch reaches the target, also when the chain never stops', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain(), 0);
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, catchUpBatch: 5 });
    const stop = new AbortController();
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
      chain.mineEmpty(2);
      if (waits.length === 3) stop.abort();
    };
    await runLoop(ix, { pollMs: 2000, signal: stop.signal, sleep, log: () => {} });
    expect(waits).toEqual([2000, 2000, 2000]);
    expect((await ix.checkpoint())?.block).toBe(chain.headNumber - 2);
  });

  it('backoff grows exponentially with jitter and caps at 60 s', () => {
    expect(backoffMs(1, 500, 60_000, () => 0)).toBe(250);
    expect(backoffMs(1, 500, 60_000, () => 1)).toBe(500);
    expect(backoffMs(4, 500, 60_000, () => 1)).toBe(4000);
    expect(backoffMs(30, 500, 60_000, () => 1)).toBe(60_000);
  });
});

describe('confirmation depth (DR-27)', () => {
  it('indexes only up to the safe block, and falls back to head - depth without a safe tag', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain(), 0); // head = 12
    chain.safeDepth = 2;
    const ix = new Indexer(h, chain, INDEXER_CONFIG);
    await ix.runUntilIdle();
    expect((await ix.checkpoint())?.block).toBe(10);
    expect((await snapshot(h)).requests.some((r) => r.vault === VAULT_B)).toBe(false);

    chain.supportsSafeTag = false;
    chain.mineEmpty(3); // head = 15
    const ix2 = new Indexer(h, chain, { ...INDEXER_CONFIG, fallbackDepth: 4 });
    await ix2.runUntilIdle();
    expect((await ix2.checkpoint())?.block).toBe(11);
  });

  it('head mode indexes past a lagging safe tag and still records the real safe block (chain 46630)', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain(), 0); // head = 12
    chain.safeDepth = 8; // safe = 4: a slow safe tag
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, confirmation: 'head', fallbackDepth: 1 });
    const steps = await ix.runUntilIdle();
    expect((await ix.checkpoint())?.block).toBe(11);
    expect(steps.at(-1)).toMatchObject({ kind: 'idle', head: 12, safe: 4 });
    const [status] = await withTx(h, (tx) => tx.select().from(tables.indexerStatus), { readOnly: true });
    expect(status).toMatchObject({ headBlock: 12, safeBlock: 4, indexedBlock: 11 });
  });

  it('keeps reorgWindow block hashes for reorg detection', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain(), 0); // head = 12
    chain.safeDepth = 0;
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, reorgWindow: 5 });
    await ix.runUntilIdle();
    const kept = await withTx(h, (tx) => tx.select({ n: tables.indexedBlock.number }).from(tables.indexedBlock), { readOnly: true });
    expect(kept.map((r) => r.n).sort((a, b) => a - b)).toEqual([8, 9, 10, 11, 12]);
  });
});

describe('sparse reads', () => {
  it('produce the same events and vault rows as full batches, below and above the safe tag', async () => {
    const snapshot = async (h: DbHandle) =>
      withTx(
        h,
        async (tx) => ({
          events: (await tx.select().from(tables.vaultEvent)).map((e) => `${e.blockNumber}:${e.logIndex}:${e.name}:${e.blockHash}:${e.blockTime.toISOString()}`).sort(),
          vaults: (await tx.select().from(tables.vault)).map((v) => JSON.stringify({ ...v, updatedAt: undefined })).sort(),
        }),
        { readOnly: true },
      );
    const build = () => {
      const c = basicLifecycle(newChain(), 0);
      c.mineEmpty(40, 'main');
      c.safeDepth = 6;
      return c;
    };
    const fullDb = await db();
    const full = new Indexer(fullDb, build(), { ...INDEXER_CONFIG, batchSize: 4, confirmation: 'head', fallbackDepth: 1 });
    await full.runUntilIdle();

    const sparseDb = await db();
    const lines: string[] = [];
    const sparse = new Indexer(sparseDb, build(), { ...INDEXER_CONFIG, batchSize: 4, confirmation: 'head', fallbackDepth: 1, catchUpBatch: 20, log: (m) => lines.push(m) });
    await sparse.runUntilIdle();

    expect((await sparse.checkpoint())?.block).toBe((await full.checkpoint())?.block);
    expect(await snapshot(sparseDb)).toEqual(await snapshot(fullDb));
    expect(lines.some((l) => l.includes('(catch-up)'))).toBe(true);
    expect(lines.some((l) => /indexed \d+\.\.\d+: /.test(l))).toBe(true);
  });

  it('near the head read two headers per step, not one per block', async () => {
    const h = await db();
    const chain = basicLifecycle(newChain(), 0);
    chain.safeDepth = 200;
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, confirmation: 'head', fallbackDepth: 0, catchUpBatch: 1000 });
    await ix.runUntilIdle();
    chain.mineEmpty(150);
    chain.calls = { logs: 0, blocks: 0 };
    expect(await ix.runOnce()).toMatchObject({ kind: 'batch', to: chain.headNumber });
    expect(chain.calls).toEqual({ logs: 3, blocks: 2 });
  });
});

describe('reorgs (AC-36, fixture part)', () => {
  /** Builds the lifecycle up to block 9, then a branch that differs from block 10 on. */
  function forkedChains() {
    const base = () => {
      const c = newChain();
      basicLifecycle(c, 0);
      c.rollback(3); // back to block 9: drop the requests 3/4, the Spill, and vault B's request
      return c;
    };
    const original = base();
    const t = (n: number) => BigInt(original.timeOf(n));
    original.mine([ev.leaf(VAULT_A, 3, 0, 3n), ev.request(VAULT_A, 3n, ETH, DEST_1, 2n * ONE_ETH, t(10) + 86_400n)], 'main');
    original.mine([ev.spilled(VAULT_A, 1n)], 'main');
    original.mine([ev.leaf(VAULT_B, 0, 0, 0n), ev.request(VAULT_B, 1n, ETH, DEST_2, ONE_ETH, t(12) + 86_400n)], 'main');
    original.mineEmpty(2, 'main');
    const branch = (c: ReturnType<typeof base>) => {
      c.mine([ev.leaf(VAULT_A, 3, 0, 3n), ev.request(VAULT_A, 3n, ETH, DEST_2, ONE_ETH, t(10) + 86_400n)], 'fork');
      c.mine([ev.cancel(VAULT_A, 3n, CANCEL_ONLY, VIA.qkey)], 'fork');
      c.mine([], 'fork');
      c.mine([ev.ethIn(VAULT_B, ONE_ETH)], 'fork');
      c.mineEmpty(2, 'fork');
      return c;
    };
    return { original, base, branch };
  }

  it.each([
    ['full batches', {}],
    ['sparse reads', { catchUpBatch: 1000, confirmation: 'head' as const, fallbackDepth: 0 }],
  ])('after a depth-5 reorg the read model equals a from-scratch index of the new canonical chain (%s)', async (_name, mode) => {
    const { original, branch, base } = forkedChains();
    const expected = await referenceSnapshot(branch(base()));
    const h = await db();
    original.safeDepth = 'catchUpBatch' in mode ? 8 : 0;
    const ix = new Indexer(h, original, { ...INDEXER_CONFIG, batchSize: 3, ...mode });
    await ix.runUntilIdle();
    expect((await snapshot(h)).requests.find((r) => r.requestId === '3' && r.vault === VAULT_A)?.closedVia).toBe('spill');

    // The chain reorganizes: blocks 10..14 are replaced.
    original.rollback(5);
    branch(original);
    const steps = await ix.runUntilIdle();
    const reorg = steps.find((s) => s.kind === 'reorg');
    expect(reorg).toMatchObject({ kind: 'reorg', ancestor: 9 });

    const afterReorg = await snapshot(h);
    expect(afterReorg).toEqual(expected);

    const r3 = afterReorg.requests.find((r) => r.requestId === '3' && r.vault === VAULT_A)!;
    expect(r3).toMatchObject({ status: 'cancelled', closedVia: 'qkey', toAddr: DEST_2 });
    expect(afterReorg.vaults.find((v) => v.address === VAULT_A)?.requestEpoch).toBe(0);
    expect(afterReorg.requests.some((r) => r.vault === VAULT_B)).toBe(false);

    const removed = await withTx(h, (tx) => tx.select().from(tables.vaultEvent).where(eq(tables.vaultEvent.removed, true)));
    expect(removed.map((e) => e.name).sort()).toEqual(['LeafUsed', 'LeafUsed', 'Spilled', 'WithdrawRequested', 'WithdrawRequested']);

    // A full rebuild from canonical events gives the same derived rows.
    await withTx(h, (tx) => rebuildChain(tx, INDEXER_CONFIG.chainId));
    expect(await snapshot(h)).toEqual(afterReorg);
  });

  it('sparse reads catch a reorg below the checkpoint that happens during a step', async () => {
    const { original, branch, base } = forkedChains();
    const expected = await referenceSnapshot(branch(base()));
    const h = await db();
    original.safeDepth = 8;
    const ix = new Indexer(h, original, { ...INDEXER_CONFIG, batchSize: 3, catchUpBatch: 1000, confirmation: 'head', fallbackDepth: 0 });
    await ix.runUntilIdle();
    original.mineEmpty(1);
    const logs = original.logs.bind(original);
    original.logs = async (q) => {
      original.logs = logs;
      const got = await logs(q);
      original.rollback(6);
      branch(original);
      return got;
    };
    expect(await ix.runOnce()).toMatchObject({ kind: 'reorg' });
    await ix.runUntilIdle();
    expect(await snapshot(h)).toEqual(expected);
  });

  it('reinstates a log that returns in a different block with the same transaction hash', async () => {
    const h = await db();
    const chain = newChain();
    chain.mine([ev.vaultCreated(VAULT_A, ROOT_1)]);
    const tx = `0x${'7a'.repeat(32)}` as const;
    chain.mine([{ ...ev.request(VAULT_A, 1n, ETH, DEST_1, ONE_ETH, 9_999_999_999n), tx }]); // block 2
    chain.mineEmpty(1);
    const ix = new Indexer(h, chain, INDEXER_CONFIG);
    await ix.runUntilIdle();

    chain.rollback(2);
    chain.mine([], 'fork'); // block 2 now empty
    chain.mine([{ ...ev.request(VAULT_A, 1n, ETH, DEST_1, ONE_ETH, 9_999_999_999n), tx }], 'fork'); // same tx in block 3
    chain.mineEmpty(1, 'fork');
    await ix.runUntilIdle();

    const rowsNow = await withTx(h, (q) => q.select().from(tables.vaultEvent).where(eq(tables.vaultEvent.txHash, tx)));
    expect(rowsNow).toHaveLength(1);
    expect(rowsNow[0]).toMatchObject({ removed: false, blockNumber: 3 });
    expect((await snapshot(h)).requests).toHaveLength(1);
  });

  it('stops with DeepReorgError when the common ancestor is outside the stored window', async () => {
    const h = await db();
    const chain = newChain();
    chain.mineEmpty(300);
    const ix = new Indexer(h, chain, { ...INDEXER_CONFIG, batchSize: 100 });
    await ix.runUntilIdle();
    chain.rollback(290);
    chain.mineEmpty(295, 'fork');
    await expect(ix.runUntilIdle()).rejects.toBeInstanceOf(DeepReorgError);
  });
});
