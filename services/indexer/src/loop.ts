/*
 * Long-running loop with exponential backoff and jitter (max 60 s) for source and database errors.
 */
import { DeepReorgError, type Indexer } from './ingest';

export function backoffMs(attempt: number, baseMs = 500, maxMs = 60_000, rand: () => number = Math.random): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.round(exp / 2 + (exp / 2) * rand());
}

export async function runLoop(
  indexer: Indexer,
  opts: { pollMs: number; signal?: AbortSignal; log?: (m: string) => void; sleep?: (ms: number) => Promise<void> },
): Promise<void> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = opts.log ?? console.log;
  let failures = 0;
  while (!opts.signal?.aborted) {
    try {
      const r = await indexer.runOnce();
      failures = 0;
      // On a fast chain new blocks arrive during every step, so waiting only when idle would never wait.
      if (r.kind === 'idle' || (r.kind === 'batch' && r.caughtUp)) await sleep(opts.pollMs);
    } catch (err) {
      if (err instanceof DeepReorgError) throw err; // Needs an operator: run a full rebuild.
      failures++;
      const wait = backoffMs(failures);
      log(`[indexer] attempt ${failures} failed: ${err instanceof Error ? err.message : String(err)}; retrying in ${wait} ms`);
      await sleep(wait);
    }
  }
}
