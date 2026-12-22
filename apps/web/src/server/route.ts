/*
 * Adapts handlers to Next.js route handlers: rate limits (DR-33), shared database handle, and a last-resort
 * 503 so internal errors never leak details.
 */
import { sharedDb, type DbHandle } from '@qeep/db';
import { rateLimit, readEnv, unavailable, type Deps } from './api';
import { sharedRateLimit, type LimitScope } from './limiter';

type Handler = (req: Request, params: Record<string, string | undefined>, deps: Deps) => Promise<Response>;

/** `scope: null` skips the shared limit, for callers that authenticate themselves (the Telegram webhook). */
export function route(handler: Handler, scope: LimitScope | null = 'read') {
  return async (req: Request, ctx: { params: Promise<Record<string, string>> }): Promise<Response> => {
    const env = readEnv();
    const limited = rateLimit(req, env);
    if (limited) return limited;
    let db: DbHandle | null = null;
    try {
      db = sharedDb();
    } catch (err) {
      console.error(`[api] database configuration error: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      const over = scope && (await sharedRateLimit(req, env, db, scope));
      if (over) return over;
      return await handler(req, (await ctx?.params) ?? {}, { db, now: new Date(), env });
    } catch (err) {
      console.error(`[api] handler failed: ${err instanceof Error ? err.message : String(err)}`);
      return unavailable();
    }
  };
}
