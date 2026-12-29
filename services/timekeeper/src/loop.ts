/*
 * Worker loop. A failed round (database or network) is logged and retried with backoff, never fatal: the host restarts
 * a crashed worker only a limited number of times, and after that notifications would stop without a sign.
 */
import { safeError } from '@qeep/db';
import { retryDelayMs } from './deliver';

export async function runWorker(
  round: () => Promise<void>,
  opts: { pollMs: number; stopped: () => boolean; sleep?: (ms: number) => Promise<void>; log?: (m: string) => void },
): Promise<void> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = opts.log ?? console.error;
  let failures = 0;
  while (!opts.stopped()) {
    let wait = opts.pollMs;
    try {
      await round();
      failures = 0;
    } catch (err) {
      wait = retryDelayMs(++failures, 1000, 60_000, Math.random);
      log(`[timekeeper] round failed (${failures} in a row): ${safeError(err)}; retrying in ${wait} ms`);
    }
    if (!opts.stopped()) await sleep(wait);
  }
}
