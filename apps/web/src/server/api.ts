/*
 * Shared pieces of the /api/v1 read API (ARCHITECTURE.md section 9).
 *
 * Response contract:
 *   success  { data, meta }            meta carries the observed block and freshness of the read model
 *   error    { error: { code, message }, meta? }
 * Result kinds the UI must tell apart:
 *   empty        200, data is [] (the index is reachable and has nothing for the query)
 *   stale        200, meta.freshness = "stale" (lag above API_STALE_AFTER_SECONDS or indexer silent)
 *   not indexed  404 vault_not_indexed / request_not_indexed (read the chain directly, UF-18)
 *   unavailable  503 source_unavailable (no database configured or it cannot be reached)
 * meta.simulated = true when the index was filled from fixtures. meta.provisionalAbi stays true until the
 * mainnet contracts are deployed: the ABI is compiled (DR-29 reconciled) but event shapes can still change
 * until then. The API never accepts key material (DR-04, AC-44).
 */
import { MAINNET_ID, TESTNET_ID } from '@/config/deployment';
import { QEEP_ENV } from '@/config/env';
import { LIVE_NETWORK } from '@/vault/chain';
import type { DbHandle, StatusView } from '@qeep/db';

export interface ApiEnv {
  chainIds: number[];
  staleAfterSeconds: number;
  statusMaxAgeSeconds: number;
  rateLimitPerMinute: number;
  /** Subscription changes per client and minute. */
  writeLimitPerMinute: number;
  telegramBot: string | null;
}

export function readEnv(env: Record<string, string | undefined> = process.env): ApiEnv {
  const fallback = LIVE_NETWORK?.chain.id ?? TESTNET_ID;
  const ids = (env.API_CHAIN_IDS || String(fallback))
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  const telegram = (env.TELEGRAM_BOT_USERNAME || '').trim();
  return {
    // A mainnet build serves mainnet only, whatever the variable says.
    chainIds: QEEP_ENV === 'mainnet' ? [MAINNET_ID] : ids.length ? ids : [fallback],
    staleAfterSeconds: Number(env.API_STALE_AFTER_SECONDS || 30),
    statusMaxAgeSeconds: Number(env.API_STATUS_MAX_AGE_SECONDS || 60),
    rateLimitPerMinute: Number(env.API_RATE_LIMIT_PER_MINUTE || 120),
    writeLimitPerMinute: Number(env.API_WRITE_LIMIT_PER_MINUTE || 10),
    telegramBot: /^[A-Za-z0-9_]{5,32}$/.test(telegram) ? telegram : null,
  };
}

export interface Deps {
  db: DbHandle | null;
  now: Date;
  env: ApiEnv;
}

export type Freshness = 'fresh' | 'stale' | 'unknown';

export interface Meta {
  chainId: number;
  /** Last block fully reflected in the response, when known. */
  indexedBlock: { number: number; hash: string | null; timestamp: string | null } | null;
  headBlock: number | null;
  safeBlock: number | null;
  /** Seconds between the indexed block's time and the response time. */
  lagSeconds: number | null;
  /** Seconds since the indexer last reported. */
  statusAgeSeconds: number | null;
  freshness: Freshness;
  simulated: boolean;
  provisionalAbi: true;
  observedAt: string;
  nextCursor?: string | null;
}

export function buildMeta(chainId: number, s: StatusView | null, deps: Deps): Meta {
  const observedAt = deps.now.toISOString();
  if (!s)
    return {
      chainId,
      indexedBlock: null,
      headBlock: null,
      safeBlock: null,
      lagSeconds: null,
      statusAgeSeconds: null,
      freshness: 'unknown',
      simulated: false,
      provisionalAbi: true,
      observedAt,
    };
  const lag = s.indexedBlockTime ? Math.max(0, Math.floor((deps.now.getTime() - s.indexedBlockTime.getTime()) / 1000)) : null;
  const age = Math.max(0, Math.floor((deps.now.getTime() - s.updatedAt.getTime()) / 1000));
  const freshness: Freshness =
    s.indexedBlock === null || lag === null ? 'unknown' : lag > deps.env.staleAfterSeconds || age > deps.env.statusMaxAgeSeconds ? 'stale' : 'fresh';
  return {
    chainId,
    indexedBlock: s.indexedBlock === null ? null : { number: s.indexedBlock, hash: s.indexedBlockHash, timestamp: s.indexedBlockTime?.toISOString() ?? null },
    headBlock: s.headBlock,
    safeBlock: s.safeBlock,
    lagSeconds: lag,
    statusAgeSeconds: age,
    freshness,
    simulated: s.sourceKind === 'fixture',
    provisionalAbi: true,
    observedAt,
  };
}

const BASE_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' };

export function json(body: unknown, status = 200, cache = 'no-store', extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, 'Cache-Control': cache, ...extra } });
}

export type ErrorCode =
  | 'invalid_param'
  | 'unsupported_chain'
  | 'vault_not_indexed'
  | 'request_not_indexed'
  | 'not_found'
  | 'source_unavailable'
  | 'notifications_unavailable'
  | 'rate_limited'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'unauthorized';

export function apiError(status: number, code: ErrorCode, message: string, meta?: Meta, extra: Record<string, string> = {}): Response {
  return json(meta ? { error: { code, message }, meta } : { error: { code, message } }, status, 'no-store', extra);
}

export const unavailable = () => apiError(503, 'source_unavailable', 'The vault index is unavailable. Read the chain directly; signing never depends on this API.');

// ---------- Validation ----------

export class InputError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_param' | 'unsupported_chain' = 'invalid_param',
  ) {
    super(message);
  }
}

export function parseChainId(raw: string | null | undefined, env: ApiEnv, fallback = false): number {
  if ((raw === null || raw === undefined || raw === '') && fallback) return env.chainIds[0];
  if (!raw || !/^\d{1,10}$/.test(raw)) throw new InputError('chainId must be a positive integer.');
  const id = Number(raw);
  if (!env.chainIds.includes(id)) throw new InputError(`chainId ${id} is not served by this deployment.`, 'unsupported_chain');
  return id;
}

export function parseAddress(raw: string | null | undefined, name = 'address'): string {
  if (!raw || !/^0x[0-9a-fA-F]{40}$/.test(raw)) throw new InputError(`${name} must be 0x followed by 40 hex characters.`);
  return raw.toLowerCase();
}

export function parseRoot(raw: string | null | undefined): string {
  if (!raw || !/^0x[0-9a-fA-F]{64}$/.test(raw)) throw new InputError('root must be 0x followed by 64 hex characters.');
  return raw.toLowerCase();
}

export function parseRequestId(raw: string | null | undefined): string {
  if (!raw || !/^\d{1,78}$/.test(raw)) throw new InputError('requestId must be a non-negative integer.');
  const v = BigInt(raw);
  if (v >= 2n ** 256n) throw new InputError('requestId is out of range.');
  return v.toString();
}

export function parseLimit(raw: string | null, def = 25, max = 100): number {
  if (raw === null || raw === '') return def;
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > max) throw new InputError(`limit must be between 1 and ${max}.`);
  return Number(raw);
}

export const encodeCursor = (c: { block: number; logIndex: number } | null) => (c ? Buffer.from(`${c.block}.${c.logIndex}`).toString('base64url') : null);

export function parseCursor(raw: string | null): { block: number; logIndex: number } | null {
  if (raw === null || raw === '') return null;
  const m = /^(\d{1,15})\.(\d{1,9})$/.exec(Buffer.from(raw, 'base64url').toString('utf8'));
  if (!m) throw new InputError('cursor is not valid.');
  return { block: Number(m[1]), logIndex: Number(m[2]) };
}

export function parseEnum<T extends string>(raw: string | null, allowed: readonly T[], name: string): T | undefined {
  if (raw === null || raw === '') return undefined;
  if (!allowed.includes(raw as T)) throw new InputError(`${name} must be one of: ${allowed.join(', ')}.`);
  return raw as T;
}

export const inputErrorResponse = (e: InputError) => apiError(400, e.code, e.message);

// ---------- Rate limiting ----------

/*
 * Fixed one-minute window per client IP, per server instance. Serverless deployments run several
 * instances, so this is only the first layer; `limiter.ts` adds counters shared by all instances (DR-33).
 */
const windows = new Map<string, { start: number; count: number }>();

export function clientKey(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  return (fwd ? fwd.split(',')[0] : req.headers.get('x-real-ip') || 'unknown').trim();
}

export function rateLimit(req: Request, env: ApiEnv, nowMs = Date.now()): Response | null {
  const key = clientKey(req);
  const w = windows.get(key);
  if (!w || nowMs - w.start >= 60_000) {
    if (windows.size > 10_000) windows.clear();
    windows.set(key, { start: nowMs, count: 1 });
    return null;
  }
  w.count++;
  if (w.count <= env.rateLimitPerMinute) return null;
  const retry = Math.ceil((w.start + 60_000 - nowMs) / 1000);
  return apiError(429, 'rate_limited', 'Too many requests. Try again shortly.', undefined, { 'Retry-After': String(retry) });
}

export const resetRateLimits = () => windows.clear();
