/*
 * Shared rate limit counters for the API (DR-33). Every serverless instance adds its hits to the same row, so the
 * limit holds across instances. Callers decide how often to write (see apps/web/src/server/limiter.ts).
 *
 * Each call is one statement with a schema-qualified table instead of `withTx`: a transaction costs four round trips,
 * which is close to a second when the API and the database are on different continents.
 */
import { sql } from 'drizzle-orm';
import { rows, type DbHandle } from './client';

const table = (h: DbHandle) => sql`${sql.identifier(h.schema)}.${sql.identifier('api_rate_window')}`;

/** Adds `hits` to the client's window and returns the total over all instances. */
export async function addRateHits(h: DbHandle, client: string, windowStart: Date, hits: number): Promise<number> {
  const [r] = await rows<{ hits: number }>(
    h.db,
    sql`INSERT INTO ${table(h)} AS w (client, window_start, hits) VALUES (${client}, ${windowStart.toISOString()}::timestamptz, ${hits})
        ON CONFLICT (client, window_start) DO UPDATE SET hits = w.hits + excluded.hits
        RETURNING w.hits`,
  );
  return Number(r.hits);
}

export async function pruneRateWindows(h: DbHandle, before: Date): Promise<void> {
  await h.db.execute(sql`DELETE FROM ${table(h)} WHERE window_start < ${before.toISOString()}::timestamptz`);
}
