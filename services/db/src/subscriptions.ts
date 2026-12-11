/*
 * Notification subscriptions (UF-19, AC-45). Opt-in flow:
 * 1. create: stores rules and token hashes, no delivery target.
 * 2. verify: the channel adapter (Telegram bot, DR-44) proves the user opened the start link; only then
 *    the target is stored, encrypted.
 * 3. unsubscribe: removes the target and stops queued jobs.
 */
import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import { withTx, type DbHandle } from './client';
import { encryptTarget, newToken, sha256Hex, type TargetKey } from './crypto';
import type { Rules } from './rules';
import { notificationOutbox, notificationSubscription } from './schema';

export const START_TOKEN_TTL_MS = 30 * 60 * 1000;

export interface CreatedSubscription {
  id: string;
  startToken: string;
  startTokenExpiresAt: Date;
  /** Shown once to the subscriber; only its hash is stored. Needed to unsubscribe. */
  managementToken: string;
}

export async function createSubscription(
  h: DbHandle,
  input: { chainId: number; vault: string; channel: 'telegram' | 'email' | 'test'; rules: Rules; now?: Date },
): Promise<CreatedSubscription> {
  const now = input.now ?? new Date();
  const startToken = newToken();
  const managementToken = newToken();
  const startTokenExpiresAt = new Date(now.getTime() + START_TOKEN_TTL_MS);
  const [row] = await withTx(h, (tx) =>
    tx
      .insert(notificationSubscription)
      .values({
        chainId: input.chainId,
        vault: input.vault.toLowerCase(),
        channel: input.channel,
        rules: input.rules,
        startTokenHash: sha256Hex(startToken),
        startTokenExpiresAt,
        managementTokenHash: sha256Hex(managementToken),
        createdAt: now,
      })
      .returning({ id: notificationSubscription.id }),
  );
  return { id: row.id, startToken, startTokenExpiresAt, managementToken };
}

export type VerifyResult = { ok: true; id: string } | { ok: false; reason: 'invalid' | 'expired' };

export async function verifySubscription(h: DbHandle, key: TargetKey, input: { startToken: string; target: string; now?: Date }): Promise<VerifyResult> {
  const now = input.now ?? new Date();
  return withTx(h, async (tx) => {
    const [sub] = await tx
      .select()
      .from(notificationSubscription)
      .where(and(eq(notificationSubscription.startTokenHash, sha256Hex(input.startToken)), isNull(notificationSubscription.deletedAt)))
      .for('update');
    if (!sub) return { ok: false, reason: 'invalid' } as const;
    if (!sub.startTokenExpiresAt || sub.startTokenExpiresAt <= now) return { ok: false, reason: 'expired' } as const;
    await tx
      .update(notificationSubscription)
      .set({
        targetCiphertext: encryptTarget(key, input.target, sub.id),
        targetKeyId: key.id,
        verifiedAt: now,
        startTokenHash: null,
        startTokenExpiresAt: null,
      })
      .where(eq(notificationSubscription.id, sub.id));
    return { ok: true, id: sub.id } as const;
  });
}

/** Returns false when the id and token do not match an active subscription (no detail is revealed). */
export async function unsubscribe(h: DbHandle, input: { id: string; managementToken: string; now?: Date }): Promise<boolean> {
  const now = input.now ?? new Date();
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) return false;
  return withTx(h, async (tx) => {
    const updated = await tx
      .update(notificationSubscription)
      .set({ targetCiphertext: null, targetKeyId: null, startTokenHash: null, startTokenExpiresAt: null, deletedAt: now })
      .where(
        and(
          eq(notificationSubscription.id, input.id),
          eq(notificationSubscription.managementTokenHash, sha256Hex(input.managementToken)),
          isNull(notificationSubscription.deletedAt),
        ),
      )
      .returning({ id: notificationSubscription.id });
    if (!updated.length) return false;
    await tx
      .update(notificationOutbox)
      .set({ status: 'skipped', skipReason: 'unsubscribed', lockedUntil: null })
      .where(and(eq(notificationOutbox.subscriptionId, input.id), inArray(notificationOutbox.status, ['queued', 'sending'])));
    return true;
  });
}

/** Closes opt-ins whose start link expired unused. Such rows never held a target. */
export async function expireStartTokens(h: DbHandle, now = new Date()): Promise<number> {
  const res = await withTx(h, (tx) =>
    tx
      .update(notificationSubscription)
      .set({ startTokenHash: null, startTokenExpiresAt: null, deletedAt: now })
      .where(and(isNull(notificationSubscription.verifiedAt), isNull(notificationSubscription.deletedAt), lt(notificationSubscription.startTokenExpiresAt, now)))
      .returning({ id: notificationSubscription.id }),
  );
  return res.length;
}
