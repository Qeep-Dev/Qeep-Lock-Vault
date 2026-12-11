/*
 * Read queries behind /api/v1 (ARCHITECTURE.md section 9). They read the rebuildable read model only.
 * Signing data (nonce, epochs, leaf bitmap) is never served from here (DR-04).
 * Callers run them inside one read-only transaction so data and freshness metadata share a snapshot.
 */
import { and, asc, desc, eq, gt, lte, sql } from 'drizzle-orm';
import type { Db } from './client';
import { indexerStatus, pendingChange, vault, vaultEvent, vaultTimekeeper, withdrawalRequest } from './schema';

/** Leaves per Q-Key tree (ARCHITECTURE.md section 4.2, TREE_HEIGHT = 10). Provisional until P3. */
export const LEAVES_PER_TREE = 1024;

export interface Cursor {
  block: number;
  logIndex: number;
}

export interface StatusView {
  chainId: number;
  sourceKind: 'fixture' | 'rpc';
  headBlock: number;
  safeBlock: number;
  indexedBlock: number | null;
  indexedBlockHash: string | null;
  indexedBlockTime: Date | null;
  updatedAt: Date;
}

export async function getStatus(q: Db, chainId: number): Promise<StatusView | null> {
  const [r] = await q.select().from(indexerStatus).where(eq(indexerStatus.chainId, chainId));
  return r ? { ...r, sourceKind: r.sourceKind as StatusView['sourceKind'] } : null;
}

export async function findVaultsByRoot(q: Db, chainId: number, root: string) {
  return q
    .select({ address: vault.address, createdBlock: vault.createdBlock, keyEpoch: vault.keyEpoch })
    .from(vault)
    .where(and(eq(vault.chainId, chainId), eq(vault.root, root.toLowerCase())))
    .orderBy(asc(vault.createdBlock), asc(vault.address))
    .limit(100);
}

export async function getVault(q: Db, chainId: number, address: string) {
  const a = address.toLowerCase();
  const [v] = await q.select().from(vault).where(and(eq(vault.chainId, chainId), eq(vault.address, a)));
  if (!v) return null;
  const tks = await q
    .select({ address: vaultTimekeeper.address })
    .from(vaultTimekeeper)
    .where(and(eq(vaultTimekeeper.chainId, chainId), eq(vaultTimekeeper.vault, a), eq(vaultTimekeeper.active, true)))
    .orderBy(asc(vaultTimekeeper.address));
  const [{ open }] = await q
    .select({ open: sql<number>`count(*)::int` })
    .from(withdrawalRequest)
    .where(and(eq(withdrawalRequest.chainId, chainId), eq(withdrawalRequest.vault, a), eq(withdrawalRequest.status, 'pending')));
  const [{ changes }] = await q
    .select({ changes: sql<number>`count(*)::int` })
    .from(pendingChange)
    .where(and(eq(pendingChange.chainId, chainId), eq(pendingChange.vault, a), eq(pendingChange.status, 'pending')));
  return {
    chainId,
    address: v.address,
    root: v.root,
    keyEpoch: v.keyEpoch,
    requestEpoch: v.requestEpoch,
    creator: v.creator,
    backup: v.backup,
    cancelOnly: v.cancelAddr,
    defaultDripSeconds: v.defaultDripS,
    timekeepers: tks.map((t) => t.address),
    leavesUsed: v.leavesUsed,
    keysLeft: Math.max(0, LEAVES_PER_TREE - v.leavesUsed),
    keysTotal: LEAVES_PER_TREE,
    openRequests: Number(open),
    pendingChanges: Number(changes),
    createdBlock: v.createdBlock,
    createdTx: v.createdTx,
    createdAt: v.createdAt.toISOString(),
  };
}

export type RequestStatusFilter = 'open' | 'pending' | 'ready' | 'cancelled' | 'executed';

type RequestRow = typeof withdrawalRequest.$inferSelect;

/** "ready" is derived: the Drip has ended and the request is still open. The chain remains authoritative. */
export function requestView(r: RequestRow, now: Date) {
  const status = r.status === 'pending' && r.executeAfter <= now ? 'ready' : r.status;
  return {
    requestId: r.requestId,
    asset: r.asset,
    to: r.toAddr,
    amount: r.amount,
    executeAfter: r.executeAfter.toISOString(),
    status,
    epoch: r.epoch,
    extensionCount: r.extensionCount,
    flaggedBy: r.flaggedBy,
    closedBy: r.closedBy,
    closedVia: r.closedVia,
    amountSent: r.amountSent,
    createdBlock: r.createdBlock,
    createdTx: r.createdTx,
    closedTx: r.closedTx,
  };
}

export async function listRequests(
  q: Db,
  chainId: number,
  address: string,
  opts: { status?: RequestStatusFilter; cursor?: Cursor | null; limit: number; now: Date },
) {
  const t = withdrawalRequest;
  const conds = [eq(t.chainId, chainId), eq(t.vault, address.toLowerCase())];
  if (opts.status === 'open') conds.push(eq(t.status, 'pending'));
  if (opts.status === 'pending') conds.push(eq(t.status, 'pending'), gt(t.executeAfter, opts.now));
  if (opts.status === 'ready') conds.push(eq(t.status, 'pending'), lte(t.executeAfter, opts.now));
  if (opts.status === 'cancelled' || opts.status === 'executed') conds.push(eq(t.status, opts.status));
  if (opts.cursor) conds.push(sql`(${t.createdBlock}, ${t.createdLogIndex}) < (${opts.cursor.block}, ${opts.cursor.logIndex})`);
  const list = await q
    .select()
    .from(t)
    .where(and(...conds))
    .orderBy(desc(t.createdBlock), desc(t.createdLogIndex))
    .limit(opts.limit + 1);
  const page = list.slice(0, opts.limit);
  const last = page[page.length - 1];
  const nextCursor: Cursor | null = list.length > opts.limit && last ? { block: last.createdBlock, logIndex: last.createdLogIndex } : null;
  return { items: page.map((r) => requestView(r, opts.now)), nextCursor };
}

export async function getRequest(q: Db, chainId: number, address: string, requestId: string, now: Date) {
  const [r] = await q
    .select()
    .from(withdrawalRequest)
    .where(and(eq(withdrawalRequest.chainId, chainId), eq(withdrawalRequest.vault, address.toLowerCase()), eq(withdrawalRequest.requestId, requestId)));
  return r ? requestView(r, now) : null;
}

export async function listChanges(q: Db, chainId: number, address: string, now: Date, limit = 100) {
  const list = await q
    .select()
    .from(pendingChange)
    .where(and(eq(pendingChange.chainId, chainId), eq(pendingChange.vault, address.toLowerCase())))
    .orderBy(desc(pendingChange.queuedBlock), desc(pendingChange.queuedLogIndex))
    .limit(limit);
  return list.map((c) => ({
    kind: c.kind,
    data: c.data,
    effectiveAt: c.effectiveAt.toISOString(),
    status: c.status,
    /** Pending and past effectiveAt: the contract may already treat it as applied (DR-21, open). */
    due: c.status === 'pending' && c.effectiveAt <= now,
    queuedBlock: c.queuedBlock,
    queuedTx: c.queuedTx,
    closedBy: c.closedBy,
    closedTx: c.closedTx,
  }));
}

/** Activity labels for the UI. Event names are provisional (DR-29). */
export const ACTIVITY_KIND: Record<string, string> = {
  VaultCreated: 'created',
  EthReceived: 'deposit',
  Transfer: 'deposit',
  WithdrawRequested: 'request',
  WithdrawCancelled: 'cancel',
  WithdrawFlagged: 'flag',
  WithdrawExecuted: 'execute',
  Spilled: 'spill',
  SpillAsset: 'spill_asset',
  ChangeQueued: 'change_queued',
  ChangeCancelled: 'change_cancelled',
  ChangeApplied: 'change_applied',
  AssetAdded: 'asset_added',
  LeafUsed: 'key_used',
};

export async function listActivity(q: Db, chainId: number, address: string, opts: { cursor?: Cursor | null; limit: number }) {
  const e = vaultEvent;
  const conds = [eq(e.chainId, chainId), eq(e.vault, address.toLowerCase()), eq(e.removed, false)];
  if (opts.cursor) conds.push(sql`(${e.blockNumber}, ${e.logIndex}) < (${opts.cursor.block}, ${opts.cursor.logIndex})`);
  const list = await q
    .select()
    .from(e)
    .where(and(...conds))
    .orderBy(desc(e.blockNumber), desc(e.logIndex))
    .limit(opts.limit + 1);
  const page = list.slice(0, opts.limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => ({
      kind: ACTIVITY_KIND[r.name] ?? 'other',
      event: r.name,
      contract: r.address,
      blockNumber: r.blockNumber,
      blockTime: r.blockTime.toISOString(),
      txHash: r.txHash,
      logIndex: r.logIndex,
      args: r.args,
    })),
    nextCursor: list.length > opts.limit && last ? { block: last.blockNumber, logIndex: last.logIndex } : null,
  };
}
