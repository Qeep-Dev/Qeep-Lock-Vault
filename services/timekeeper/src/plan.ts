/*
 * Turns confirmed WithdrawRequested events into durable work (ARCHITECTURE.md section 10):
 * - one outbox job per matching verified subscription, unique per (subscription, event) (AC-19);
 * - one flag intent per request when the bot's flag rules match and the bot is an active Timekeeper
 *   of the vault. Sending flag() on-chain is P3 work; P2 records the intent only.
 * Reads vault_event by ingest sequence; the cursor advances in the same transaction as the writes.
 * Only confirmed (safe) events reach vault_event in P2; unconfirmed fast-path notices are deferred (DR-32).
 */
import { evaluateRules, rows, tables, withTx, type DbHandle, type Hex, type Rules } from '@qeep/db';
import { and, asc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type { NotificationPayload } from './transport';

const { vaultEvent, notificationSubscription, vaultTimekeeper, timekeeperAction, workerCursor } = tables;
export const PLAN_WORKER = 'timekeeper-plan';
const LOCK_NAMESPACE = 0x51ee7;

export interface PlanConfig {
  chainId: number;
  /** Public address of the Timekeeper bot. Its key lives with the operator, never here. */
  botAddress?: Hex | null;
  /** Rules that make the bot record a flag intent (no "all"). */
  flagRules?: Rules | null;
  /** Origin for deep links, for example https://app.example. Relative links when unset. */
  linkOrigin?: string | null;
  batch?: number;
  now?: () => Date;
}

export const eventKey = (chainId: number, txHash: string, logIndex: number) => `${chainId}:${txHash}:${logIndex}`;

export function requestLink(origin: string | null | undefined, chainId: number, vault: string, requestId: string) {
  return `${origin ?? ''}/app/v/${chainId}/${vault}/withdrawals/${requestId}`;
}

export async function planNotifications(h: DbHandle, cfg: PlanConfig) {
  const now = (cfg.now ?? (() => new Date()))();
  return withTx(h, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_NAMESPACE}, ${cfg.chainId})`);
    const [cur] = await tx
      .select()
      .from(workerCursor)
      .where(and(eq(workerCursor.worker, PLAN_WORKER), eq(workerCursor.chainId, cfg.chainId)));
    const events = await tx
      .select()
      .from(vaultEvent)
      .where(and(eq(vaultEvent.chainId, cfg.chainId), eq(vaultEvent.name, 'WithdrawRequested'), gt(vaultEvent.seq, cur?.lastSeq ?? 0)))
      .orderBy(asc(vaultEvent.seq))
      .limit(cfg.batch ?? 200);

    let jobs = 0;
    let intents = 0;
    for (const ev of events) {
      if (ev.removed) continue;
      const a = ev.args as Record<string, string>;
      const [{ used }] = await rows<{ used: boolean }>(
        tx,
        sql`SELECT EXISTS (
              SELECT 1 FROM vault_event p
              WHERE p.chain_id = ${ev.chainId} AND p.vault = ${ev.vault} AND p.name = 'WithdrawRequested' AND NOT p.removed
                AND p.args->>'to' = ${a.to} AND (p.block_number, p.log_index) < (${ev.blockNumber}, ${ev.logIndex})
            ) AS used`,
      );
      const facts = { asset: a.asset, amount: BigInt(a.amount), newDestination: !used, at: ev.blockTime };
      const key = eventKey(ev.chainId, ev.txHash, ev.logIndex);
      const base: Omit<NotificationPayload, 'matchedRules'> = {
        chainId: ev.chainId,
        vault: ev.vault,
        requestId: a.requestId,
        asset: a.asset,
        amount: a.amount,
        to: a.to,
        executeAfter: new Date(Number(a.executeAfter) * 1000).toISOString(),
        requestedAt: ev.blockTime.toISOString(),
        blockNumber: ev.blockNumber,
        txHash: ev.txHash,
        link: requestLink(cfg.linkOrigin, ev.chainId, ev.vault, a.requestId),
      };

      const subs = await tx
        .select()
        .from(notificationSubscription)
        .where(
          and(
            eq(notificationSubscription.chainId, ev.chainId),
            eq(notificationSubscription.vault, ev.vault),
            isNotNull(notificationSubscription.verifiedAt),
            isNull(notificationSubscription.deletedAt),
          ),
        );
      for (const sub of subs) {
        const matched = evaluateRules(sub.rules as Rules, facts);
        if (!matched.length) continue;
        const payload: NotificationPayload = { ...base, matchedRules: matched };
        // A job skipped because its event left the canonical chain is re-queued if the event returns.
        const res = await rows(
          tx,
          sql`INSERT INTO notification_outbox (subscription_id, chain_id, vault, request_id, event_key, payload, status, next_attempt_at)
              VALUES (${sub.id}, ${ev.chainId}, ${ev.vault}, ${a.requestId}, ${key}, ${JSON.stringify(payload)}::jsonb, 'queued', ${now.toISOString()}::timestamptz)
              ON CONFLICT (subscription_id, event_key) DO UPDATE
                SET status = 'queued', attempts = 0, next_attempt_at = excluded.next_attempt_at, skip_reason = NULL, last_error = NULL, locked_until = NULL
                WHERE notification_outbox.status = 'skipped' AND notification_outbox.skip_reason = 'event_removed'
              RETURNING id`,
        );
        jobs += res.length;
      }

      if (cfg.botAddress && cfg.flagRules) {
        const matched = evaluateRules(cfg.flagRules, facts).filter((r) => r !== 'all');
        if (matched.length) {
          const [tk] = await tx
            .select()
            .from(vaultTimekeeper)
            .where(
              and(
                eq(vaultTimekeeper.chainId, ev.chainId),
                eq(vaultTimekeeper.vault, ev.vault),
                eq(vaultTimekeeper.address, cfg.botAddress.toLowerCase()),
                eq(vaultTimekeeper.active, true),
              ),
            );
          if (tk) {
            const res = await tx
              .insert(timekeeperAction)
              .values({
                chainId: ev.chainId,
                vault: ev.vault,
                requestId: a.requestId,
                rule: matched.join(','),
                botAddress: cfg.botAddress.toLowerCase(),
                eventKey: key,
                status: 'intent_recorded',
              })
              .onConflictDoNothing()
              .returning({ id: timekeeperAction.id });
            intents += res.length;
          }
        }
      }
    }

    const last = events[events.length - 1];
    if (last)
      await tx
        .insert(workerCursor)
        .values({ worker: PLAN_WORKER, chainId: cfg.chainId, lastSeq: last.seq, updatedAt: now })
        .onConflictDoUpdate({ target: [workerCursor.worker, workerCursor.chainId], set: { lastSeq: last.seq, updatedAt: now } });
    return { events: events.length, jobs, intents };
  });
}
