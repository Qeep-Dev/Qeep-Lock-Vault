/*
 * Shared rate limit counters for the API (DR-33). Every serverless instance adds its hits to the same row, so the
 * limit holds across instances. Callers decide how often to write (see apps/web/src/server/limiter.ts).
 */
import { sql } from 'drizzle-orm';
import { rows, withTx, type DbHandle } from './client';

/** Adds `hits` to the client's window and returns the total over all instances. */
export async function addRateHits(h: DbHandle, client: string, windowStart: Date, hits: number): Promise<number> {
  const [r] = await withTx(h, (tx) =>
    rows<{ hits: number }>(
      tx,
      sql`INSERT INTO api_rate_window (client, window_start, hits) VALUES (${client}, ${windowStart.toISOString()}::timestamptz, ${hits})
          ON CONFLICT (client, window_start) DO UPDATE SET hits = api_rate_window.hits + excluded.hits
          RETURNING hits`,
    ),
  );
  return Number(r.hits);
}

export async function pruneRateWindows(h: DbHandle, before: Date): Promise<void> {
  await withTx(h, (tx) => tx.execute(sql`DELETE FROM api_rate_window WHERE window_start < ${before.toISOString()}::timestamptz`));
}
