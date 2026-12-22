/*
 * API rate limiting in two layers (DR-33):
 *   1. `rateLimit` (api.ts): in-memory window per server instance. Always on, costs nothing.
 *   2. This file: counters shared by every instance through PostgreSQL. Reads are written in batches, so ten
 *      requests cost one small write and a client can exceed the limit by at most 9 requests per instance.
 *      Subscription changes are counted one by one against a lower limit.
 * Clients are stored as HMAC(ip) with a server-side key, never as an IP address. If the counters cannot be reached
 * (database down, slow, or not migrated yet), the request goes through with layer 1 only.
 */
import { createHash, createHmac } from 'node:crypto';
import { addRateHits, pruneRateWindows, type DbHandle } from '@qeep/db';
import { apiError, clientKey, type ApiEnv } from './api';

export type LimitScope = 'read' | 'write';

const WINDOW_MS = 60_000;
const READ_BATCH = 10;
/** One database round trip between distant regions is about 250 ms; the rest covers opening a connection. */
const TIMEOUT_MS = 1500;
const KEEP_MS = 10 * WINDOW_MS;

interface Local {
  window: number;
  /** Hits not written yet. */
  pending: number;
  /** Total over all instances at the last write. */
  shared: number;
}

const local = new Map<string, Local>();
let lastWarning = 0;
let lastPrune = 0;

const hashKey = (() => {
  let k: Buffer | null = null;
  return () => (k ??= createHash('sha256').update(`qeep-rate:${process.env.SUBSCRIPTION_ENCRYPTION_KEY || process.env.DATABASE_URL || 'local'}`).digest());
})();
const clientHash = (ip: string, scope: LimitScope) => `${scope}:${createHmac('sha256', hashKey()).update(ip).digest('hex').slice(0, 32)}`;

function withTimeout<T>(p: Promise<T>): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, reject) => (t = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)))]).finally(() => clearTimeout(t));
}

export async function sharedRateLimit(req: Request, env: ApiEnv, db: DbHandle | null, scope: LimitScope, nowMs = Date.now()): Promise<Response | null> {
  if (!db) return null;
  const limit = scope === 'write' ? env.writeLimitPerMinute : env.rateLimitPerMinute;
  const batch = scope === 'write' ? 1 : Math.min(READ_BATCH, limit);
  const window = Math.floor(nowMs / WINDOW_MS) * WINDOW_MS;
  const client = clientHash(clientKey(req), scope);
  let s = local.get(client);
  if (!s || s.window !== window) {
    if (local.size > 10_000) local.clear();
    s = { window, pending: 0, shared: 0 };
    local.set(client, s);
  }
  s.pending++;
  if (s.pending >= batch && s.shared <= limit) {
    const hits = s.pending;
    s.pending = 0;
    try {
      s.shared = Math.max(s.shared, await withTimeout(addRateHits(db, client, new Date(window), hits)));
      if (nowMs - lastPrune > KEEP_MS) {
        lastPrune = nowMs;
        await withTimeout(pruneRateWindows(db, new Date(nowMs - KEEP_MS)));
      }
    } catch (err) {
      if (nowMs - lastWarning > WINDOW_MS) {
        lastWarning = nowMs;
        console.error(`[api] shared rate limit unavailable, using the per-instance limit: ${err instanceof Error ? err.message.slice(0, 120) : 'unknown error'}`);
      }
    }
  }
  if (s.shared + s.pending <= limit) return null;
  const retry = Math.max(1, Math.ceil((window + WINDOW_MS - nowMs) / 1000));
  return apiError(429, 'rate_limited', 'Too many requests. Try again shortly.', undefined, { 'Retry-After': String(retry) });
}

/** Test hook: a fresh server instance. */
export const resetSharedRateLimits = () => {
  local.clear();
  lastPrune = 0;
};
