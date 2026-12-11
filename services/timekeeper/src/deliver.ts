/*
 * Outbox delivery (ARCHITECTURE.md section 10).
 * - Jobs are claimed with FOR UPDATE SKIP LOCKED and a lease, so parallel workers never take the same job
 *   and a crashed worker's job is reclaimed after the lease expires.
 * - Before sending, the job is re-checked against the read model. It is skipped when its event left the
 *   canonical chain, the request was cancelled (including by Spill) or executed, or the subscriber left.
 *   A request whose Drip has ended but is still open is delivered as "ready": the owner can still Spill.
 * - Failures retry with exponential backoff and jitter; after maxAttempts the job is dropped and an alert
 *   is raised. Delivery is at-least-once: a crash after a send and before the status write can repeat a
 *   message, so transports receive a stable idempotency key.
 */
import { decryptTarget, requestView, rows, safeError, tables, withTx, type DbHandle, type TargetKey } from '@qeep/db';
import { and, eq, sql } from 'drizzle-orm';
import { TransportError, type NotificationPayload, type Transport } from './transport';

const { notificationOutbox, notificationSubscription, vaultEvent, withdrawalRequest } = tables;

export interface DeliverConfig {
  key: TargetKey;
  maxAttempts?: number;
  leaseMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  batch?: number;
  now?: () => Date;
  rand?: () => number;
  alert?: (msg: string) => void;
}

export interface DeliverResult {
  sent: number;
  retried: number;
  dropped: number;
  skipped: number;
}

type Job = typeof notificationOutbox.$inferSelect;

export function retryDelayMs(attempt: number, base: number, max: number, rand: () => number) {
  const exp = Math.min(max, base * 2 ** Math.max(0, attempt - 1));
  return Math.round(exp / 2 + (exp / 2) * rand());
}

async function claim(h: DbHandle, now: Date, leaseMs: number, batch: number): Promise<Job[]> {
  return withTx(h, async (tx) => {
    const claimed = await rows<{ id: number | string }>(
      tx,
      sql`UPDATE notification_outbox SET status = 'sending', attempts = attempts + 1, locked_until = ${new Date(now.getTime() + leaseMs).toISOString()}::timestamptz
          WHERE id IN (
            SELECT id FROM notification_outbox
            WHERE status IN ('queued', 'sending') AND next_attempt_at <= ${now.toISOString()}::timestamptz
              AND (locked_until IS NULL OR locked_until < ${now.toISOString()}::timestamptz)
            ORDER BY next_attempt_at, id
            LIMIT ${batch}
            FOR UPDATE SKIP LOCKED)
          RETURNING id`,
    );
    if (!claimed.length) return [];
    const ids = claimed.map((r) => Number(r.id));
    return tx.select().from(notificationOutbox).where(sql`${notificationOutbox.id} IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  });
}

type Check = { ok: true; status: 'pending' | 'ready'; channel: string; ciphertext: string } | { ok: false; reason: string };

async function check(h: DbHandle, job: Job, now: Date): Promise<Check> {
  return withTx(
    h,
    async (tx) => {
      const [, txHash, logIndex] = job.eventKey.split(':');
      const [ev] = await tx
        .select({ removed: vaultEvent.removed })
        .from(vaultEvent)
        .where(and(eq(vaultEvent.chainId, job.chainId), eq(vaultEvent.txHash, txHash), eq(vaultEvent.logIndex, Number(logIndex))));
      if (!ev || ev.removed) return { ok: false, reason: 'event_removed' };
      const [sub] = await tx.select().from(notificationSubscription).where(eq(notificationSubscription.id, job.subscriptionId));
      if (!sub || sub.deletedAt || !sub.verifiedAt || !sub.targetCiphertext) return { ok: false, reason: 'unsubscribed' };
      const [req] = await tx
        .select()
        .from(withdrawalRequest)
        .where(and(eq(withdrawalRequest.chainId, job.chainId), eq(withdrawalRequest.vault, job.vault), eq(withdrawalRequest.requestId, job.requestId)));
      if (!req) return { ok: false, reason: 'event_removed' };
      const view = requestView(req, now);
      if (view.status === 'cancelled') return { ok: false, reason: req.closedVia === 'spill' ? 'request_spilled' : 'request_cancelled' };
      if (view.status === 'executed') return { ok: false, reason: 'request_executed' };
      return { ok: true, status: view.status as 'pending' | 'ready', channel: sub.channel, ciphertext: sub.targetCiphertext };
    },
    { readOnly: true },
  );
}

/** Writes the outcome only if this worker still owns the job (same attempt, still sending). */
async function finish(h: DbHandle, job: Job, set: Partial<typeof notificationOutbox.$inferInsert>) {
  await withTx(h, (tx) =>
    tx
      .update(notificationOutbox)
      .set(set)
      .where(and(eq(notificationOutbox.id, job.id), eq(notificationOutbox.status, 'sending'), eq(notificationOutbox.attempts, job.attempts))),
  );
}

export async function deliverDue(h: DbHandle, transport: Transport, cfg: DeliverConfig): Promise<DeliverResult> {
  const now = (cfg.now ?? (() => new Date()))();
  const maxAttempts = cfg.maxAttempts ?? 8;
  const alert = cfg.alert ?? ((m: string) => console.error(m));
  const out: DeliverResult = { sent: 0, retried: 0, dropped: 0, skipped: 0 };

  for (const job of await claim(h, now, cfg.leaseMs ?? 60_000, cfg.batch ?? 20)) {
    const c = await check(h, job, now);
    if (!c.ok) {
      await finish(h, job, { status: 'skipped', skipReason: c.reason, lockedUntil: null });
      out.skipped++;
      continue;
    }
    try {
      const target = decryptTarget(cfg.key, c.ciphertext, job.subscriptionId);
      await transport.send({
        channel: c.channel,
        target,
        idempotencyKey: `${job.eventKey}:${job.subscriptionId}`,
        payload: job.payload as NotificationPayload,
        requestStatus: c.status,
      });
      await finish(h, job, { status: 'sent', sentAt: now, lockedUntil: null, lastError: null });
      out.sent++;
    } catch (err) {
      const permanent = err instanceof TransportError && err.permanent;
      if (permanent || job.attempts >= maxAttempts) {
        await finish(h, job, { status: 'dropped', lastError: safeError(err), lockedUntil: null });
        alert(`[timekeeper] notification ${job.id} dropped after ${job.attempts} attempts: ${safeError(err)}`);
        out.dropped++;
      } else {
        const delay = retryDelayMs(job.attempts, cfg.baseDelayMs ?? 30_000, cfg.maxDelayMs ?? 3_600_000, cfg.rand ?? Math.random);
        await finish(h, job, { status: 'queued', lastError: safeError(err), lockedUntil: null, nextAttemptAt: new Date(now.getTime() + delay) });
        out.retried++;
      }
    }
  }
  return out;
}
