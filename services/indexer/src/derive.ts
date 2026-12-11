/*
 * Derived read model. One function applies one canonical event; incremental indexing and full rebuilds
 * both use it, in (block_number, log_index) order, so they produce the same rows (AC-36).
 * Semantics follow the compiled contracts (contracts/src) and stay proposals where DR-14, DR-21, DR-22 are
 * not decided. Lazy application of due changes (DR-21) is mirrored at read time in @qeep/db getVault.
 */
import { tables, type Db } from '@qeep/db';
import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';

const { vault, vaultTimekeeper, withdrawalRequest, pendingChange, vaultEvent } = tables;

export interface StoredEvent {
  chainId: number;
  name: string;
  vault: string;
  address: string;
  args: Record<string, unknown>;
  blockNumber: number;
  blockTime: Date;
  txHash: string;
  logIndex: number;
}

const s = (v: unknown) => String(v);
const secs = (v: unknown) => new Date(Number(v) * 1000);

async function latestPendingChange(tx: Db, e: StoredEvent, kind: string) {
  const [c] = await tx
    .select()
    .from(pendingChange)
    .where(and(eq(pendingChange.chainId, e.chainId), eq(pendingChange.vault, e.vault), eq(pendingChange.kind, kind), eq(pendingChange.status, 'pending')))
    .orderBy(desc(pendingChange.queuedBlock), desc(pendingChange.queuedLogIndex))
    .limit(1);
  return c;
}

const changeKey = (c: typeof pendingChange.$inferSelect) =>
  and(eq(pendingChange.chainId, c.chainId), eq(pendingChange.vault, c.vault), eq(pendingChange.queuedTx, c.queuedTx), eq(pendingChange.queuedLogIndex, c.queuedLogIndex));

const requestKey = (e: StoredEvent) =>
  and(eq(withdrawalRequest.chainId, e.chainId), eq(withdrawalRequest.vault, e.vault), eq(withdrawalRequest.requestId, s(e.args.requestId)));

async function setTimekeeper(tx: Db, e: StoredEvent, address: string, active: boolean) {
  await tx
    .insert(vaultTimekeeper)
    .values({ chainId: e.chainId, vault: e.vault, address, active, updatedBlock: e.blockNumber })
    .onConflictDoUpdate({
      target: [vaultTimekeeper.chainId, vaultTimekeeper.vault, vaultTimekeeper.address],
      set: { active, updatedBlock: e.blockNumber },
    });
}

export async function applyEvent(tx: Db, e: StoredEvent): Promise<void> {
  const a = e.args;
  switch (e.name) {
    case 'VaultCreated': {
      await tx
        .insert(vault)
        .values({
          chainId: e.chainId,
          address: e.vault,
          factory: e.address,
          root: s(a.root),
          creator: s(a.creator),
          backup: s(a.backup),
          cancelAddr: a.cancelAddr === '0x0000000000000000000000000000000000000000' ? null : s(a.cancelAddr),
          defaultDripS: Number(a.defaultDrip),
          createdBlock: e.blockNumber,
          createdTx: e.txHash,
          createdAt: e.blockTime,
          updatedBlock: e.blockNumber,
        })
        .onConflictDoNothing();
      for (const tk of (a.timekeepers as string[]) ?? []) await setTimekeeper(tx, e, tk, true);
      return;
    }
    case 'LeafUsed': {
      // Counts keys used in the current key epoch, for display only. Signing reads the chain (DR-04).
      await tx
        .update(vault)
        .set({ leavesUsed: sql`${vault.leavesUsed} + 1`, updatedBlock: e.blockNumber })
        .where(and(eq(vault.chainId, e.chainId), eq(vault.address, e.vault), eq(vault.keyEpoch, Number(a.keyEpoch))));
      return;
    }
    case 'WithdrawRequested': {
      await tx
        .insert(withdrawalRequest)
        .values({
          chainId: e.chainId,
          vault: e.vault,
          requestId: s(a.requestId),
          asset: s(a.asset),
          toAddr: s(a.to),
          amount: s(a.amount),
          executeAfter: secs(a.executeAfter),
          epoch: Number(a.epoch),
          status: 'pending',
          createdBlock: e.blockNumber,
          createdLogIndex: e.logIndex,
          createdTx: e.txHash,
          updatedBlock: e.blockNumber,
        })
        .onConflictDoNothing();
      return;
    }
    case 'WithdrawCancelled': {
      await tx
        .update(withdrawalRequest)
        .set({ status: 'cancelled', closedBy: s(a.by), closedVia: a.via === 'cancel_addr' ? 'cancel_addr' : 'qkey', closedTx: e.txHash, updatedBlock: e.blockNumber })
        .where(and(requestKey(e), eq(withdrawalRequest.status, 'pending')));
      return;
    }
    case 'WithdrawFlagged': {
      await tx
        .update(withdrawalRequest)
        .set({
          executeAfter: secs(a.newExecuteAfter),
          extensionCount: sql`${withdrawalRequest.extensionCount} + 1`,
          flaggedBy: s(a.timekeeper),
          updatedBlock: e.blockNumber,
        })
        .where(and(requestKey(e), eq(withdrawalRequest.status, 'pending')));
      return;
    }
    case 'WithdrawExecuted': {
      await tx
        .update(withdrawalRequest)
        .set({ status: 'executed', closedBy: s(a.executor), closedVia: 'execute', amountSent: s(a.amountSent), closedTx: e.txHash, updatedBlock: e.blockNumber })
        .where(and(requestKey(e), eq(withdrawalRequest.status, 'pending')));
      return;
    }
    case 'Spilled': {
      // DR-07: Spill bumps the request epoch; every open request from an older epoch is closed.
      const newEpoch = Number(a.newEpoch);
      await tx
        .update(vault)
        .set({ requestEpoch: newEpoch, updatedBlock: e.blockNumber })
        .where(and(eq(vault.chainId, e.chainId), eq(vault.address, e.vault)));
      await tx
        .update(withdrawalRequest)
        .set({ status: 'cancelled', closedVia: 'spill', closedBy: null, closedTx: e.txHash, updatedBlock: e.blockNumber })
        .where(
          and(
            eq(withdrawalRequest.chainId, e.chainId),
            eq(withdrawalRequest.vault, e.vault),
            eq(withdrawalRequest.status, 'pending'),
            lt(withdrawalRequest.epoch, newEpoch),
          ),
        );
      return;
    }
    case 'ChangeQueued': {
      await tx
        .insert(pendingChange)
        .values({
          chainId: e.chainId,
          vault: e.vault,
          kind: s(a.kind),
          data: a.data as Record<string, unknown>,
          effectiveAt: secs(a.effectiveAt),
          status: 'pending',
          queuedBlock: e.blockNumber,
          queuedTx: e.txHash,
          queuedLogIndex: e.logIndex,
        })
        .onConflictDoNothing();
      return;
    }
    case 'ChangeCancelled': {
      const c = await latestPendingChange(tx, e, s(a.kind));
      if (c) await tx.update(pendingChange).set({ status: 'cancelled', closedBy: s(a.by), closedTx: e.txHash }).where(changeKey(c));
      return;
    }
    case 'ChangeApplied': {
      const c = await latestPendingChange(tx, e, s(a.kind));
      if (!c) return;
      await tx.update(pendingChange).set({ status: 'applied', closedTx: e.txHash }).where(changeKey(c));
      const d = c.data as { address?: string; root?: string };
      const where = and(eq(vault.chainId, e.chainId), eq(vault.address, e.vault));
      if (c.kind === 'BACKUP' && d.address) await tx.update(vault).set({ backup: d.address, updatedBlock: e.blockNumber }).where(where);
      if (c.kind === 'CANCEL_ADDR' && d.address)
        await tx
          .update(vault)
          .set({ cancelAddr: d.address === '0x0000000000000000000000000000000000000000' ? null : d.address, updatedBlock: e.blockNumber })
          .where(where);
      if (c.kind === 'ROOT' && d.root)
        await tx.update(vault).set({ root: d.root, keyEpoch: sql`${vault.keyEpoch} + 1`, leavesUsed: 0, updatedBlock: e.blockNumber }).where(where);
      if (c.kind === 'TK_ADD' && d.address) await setTimekeeper(tx, e, d.address, true);
      if (c.kind === 'TK_REMOVE' && d.address) await setTimekeeper(tx, e, d.address, false);
      return;
    }
    default:
      // EthReceived, Transfer, SpillAsset, AssetAdded: activity only.
      return;
  }
}

/** Deletes and replays derived rows for the given vaults from canonical events. */
export async function rebuildVaults(tx: Db, chainId: number, vaults: string[]): Promise<number> {
  if (!vaults.length) return 0;
  for (const t of [withdrawalRequest, pendingChange, vaultTimekeeper] as const)
    await tx.delete(t).where(and(eq(t.chainId, chainId), inArray(t.vault, vaults)));
  await tx.delete(vault).where(and(eq(vault.chainId, chainId), inArray(vault.address, vaults)));
  const events = await tx
    .select()
    .from(vaultEvent)
    .where(and(eq(vaultEvent.chainId, chainId), inArray(vaultEvent.vault, vaults), eq(vaultEvent.removed, false)))
    .orderBy(asc(vaultEvent.blockNumber), asc(vaultEvent.logIndex));
  for (const ev of events) await applyEvent(tx, { ...ev, args: ev.args as Record<string, unknown> });
  return events.length;
}

/** Clears every derived row of a chain and replays all canonical events. */
export async function rebuildChain(tx: Db, chainId: number): Promise<number> {
  const list = await tx.selectDistinct({ vault: vaultEvent.vault }).from(vaultEvent).where(eq(vaultEvent.chainId, chainId));
  for (const t of [withdrawalRequest, pendingChange, vaultTimekeeper] as const) await tx.delete(t).where(eq(t.chainId, chainId));
  await tx.delete(vault).where(eq(vault.chainId, chainId));
  let n = 0;
  for (let i = 0; i < list.length; i += 500) n += await rebuildVaults(tx, chainId, list.slice(i, i + 500).map((r) => r.vault));
  return n;
}
