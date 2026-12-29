/*
 * Database access. Every unit of work runs in a transaction that sets search_path with SET LOCAL, so the
 * same code works on a direct connection, the Supabase session pooler, the Supabase transaction pooler
 * (where session settings do not persist), and PGlite in tests.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import * as schema from './schema';

export type Schema = typeof schema;
export type Db = PgDatabase<PgQueryResultHKT, Schema>;

export interface DbHandle {
  db: Db;
  /** Postgres schema holding the QEEP tables (QEEP_DB_SCHEMA). */
  schema: string;
  kind: 'pg' | 'pglite';
  /** Set for real PostgreSQL connections, so that withTx can manage the connection itself. */
  pool?: Pick<pg.Pool, 'connect'>;
  close(): Promise<void>;
}

const SCHEMA_RE = /^[a-z_][a-z0-9_]{0,62}$/;

export function schemaName(value: string | undefined = process.env.QEEP_DB_SCHEMA): string {
  const s = (value || 'qeep').trim();
  if (!SCHEMA_RE.test(s)) throw new Error(`Invalid QEEP_DB_SCHEMA: ${JSON.stringify(s)}`);
  return s;
}

/**
 * TLS settings with certificate verification. The provider CA certificate is public (Supabase:
 * services/db/certs/supabase-prod-ca-2021.crt). Sources, first match wins:
 * - DATABASE_SSL_CA: the PEM text itself (for hosts that do not ship repository files, such as Vercel functions);
 * - DATABASE_SSL_CA_FILE: an absolute path, or a path relative to the repository root.
 * Without either, the connection string decides (no verification of the server certificate).
 */
export function sslConfig(): pg.PoolConfig['ssl'] {
  const pem = process.env.DATABASE_SSL_CA?.replace(/\\n/g, '\n').trim();
  if (pem) return { ca: pem, rejectUnauthorized: true };
  const caFile = process.env.DATABASE_SSL_CA_FILE?.trim();
  if (!caFile) return undefined;
  const candidates = isAbsolute(caFile)
    ? [caFile]
    : [resolve(dirname(fileURLToPath(import.meta.url)), '../../..', caFile), resolve(process.cwd(), caFile), resolve(process.cwd(), '../..', caFile)];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`DATABASE_SSL_CA_FILE not found: ${caFile}`);
  return { ca: readFileSync(found, 'utf8'), rejectUnauthorized: true };
}

export function connectPg(url: string, schemaOverride?: string, opts: { max?: number } = {}): DbHandle {
  const pool = new pg.Pool({ connectionString: url, max: opts.max ?? 5, ssl: sslConfig(), idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
  // Connection errors must never print the connection string.
  pool.on('error', (err) => console.error(`[db] pool error: ${err.message}`));
  return { db: drizzle(pool, { schema }) as unknown as Db, schema: schemaName(schemaOverride), kind: 'pg', pool, close: () => pool.end() };
}

let shared: DbHandle | null | undefined;

/** Lazily created process-wide handle. Returns null when DATABASE_URL is not configured. */
export function sharedDb(): DbHandle | null {
  if (shared !== undefined) return shared;
  const url = process.env.DATABASE_URL;
  shared = url ? connectPg(url, undefined, { max: Number(process.env.DATABASE_POOL_MAX || 3) }) : null;
  return shared;
}

/** Test hook: replace the shared handle (or reset it with undefined). */
export function setSharedDb(handle: DbHandle | null | undefined): void {
  shared = handle;
}

export async function withTx<T>(h: DbHandle, fn: (tx: Db) => Promise<T>, opts: { readOnly?: boolean } = {}): Promise<T> {
  let started = false;
  const run = (db: Db) =>
    db.transaction(
      async (tx) => {
        started = true;
        await tx.execute(sql.raw(`SET LOCAL search_path TO "${h.schema}"`));
        return fn(tx as unknown as Db);
      },
      opts.readOnly ? { accessMode: 'read only' } : undefined,
    );
  if (!h.pool) return run(h.db);
  // The connection is taken and returned here, not by Drizzle: Drizzle never returns one whose BEGIN fails, and a few
  // of those empty the pool for good. A serverless host freezes idle instances, so after a pause every pooled
  // connection can be dead. BEGIN then fails before any work was done, and the next connection is tried.
  for (let attempt = 1; ; attempt++) {
    const client = await h.pool.connect();
    let lost = false;
    // The pool listens for errors only while it holds the connection. Without a listener here, a dropped connection is
    // an unhandled 'error' event and ends the process. The failed query reports the problem.
    const onError = () => void (lost = true);
    client.on('error', onError);
    try {
      return await run(drizzle(client, { schema }) as unknown as Db);
    } catch (err) {
      lost ||= connectionLost(err);
      if (!lost || started || attempt >= MAX_CONNECTION_TRIES) throw err;
    } finally {
      client.off('error', onError);
      client.release(lost);
    }
  }
}

/** One more than the largest pool in use (DATABASE_POOL_MAX 3, workers 5). */
const MAX_CONNECTION_TRIES = 6;

/** The server or the network closed the connection. Drizzle wraps the driver's error in `cause`. */
function connectionLost(err: unknown): boolean {
  for (let e = err as { message?: string; code?: string; cause?: unknown } | undefined, i = 0; e && i < 5; e = e.cause as typeof e, i++) {
    if (/^(ECONNRESET|EPIPE|57P01|57P02|57P05|08\d{3})$/.test(e.code ?? '')) return true;
    if (/connection terminated|client has encountered a connection error|not queryable|server closed the connection/i.test(e.message ?? '')) return true;
  }
  return false;
}

/** Runs raw SQL and returns rows, independent of the driver's result shape. */
export async function rows<T = Record<string, unknown>>(q: Db, query: ReturnType<typeof sql>): Promise<T[]> {
  const res = (await q.execute(query)) as unknown as { rows: T[] };
  return res.rows;
}
