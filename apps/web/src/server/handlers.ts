/*
 * /api/v1 handlers. Each read runs in one read-only transaction so `data` and `meta` come from the same
 * snapshot. Route files in src/app/api/v1 only adapt Next.js to these functions.
 */
import {
  createSubscription,
  findVaultsByRoot,
  getRequest,
  getStatus,
  getVault,
  listActivity,
  listChanges,
  listRequests,
  parseRules,
  unsubscribe,
  withTx,
  type Db,
} from '@qeep/db';
import { START_PREFIX } from './telegram';
import {
  InputError,
  apiError,
  buildMeta,
  encodeCursor,
  inputErrorResponse,
  json,
  parseAddress,
  parseChainId,
  parseCursor,
  parseEnum,
  parseLimit,
  parseRequestId,
  parseRoot,
  unavailable,
  type Deps,
  type Meta,
} from './api';

type Params = Record<string, string | undefined>;

const REQUEST_STATUSES = ['open', 'pending', 'ready', 'cancelled', 'executed'] as const;

/** Runs a read in one snapshot. Maps input errors to 400 and database failures to 503. */
async function read(deps: Deps, chainId: number, fn: (tx: Db, meta: Meta) => Promise<Response>): Promise<Response> {
  if (!deps.db) return unavailable();
  const db = deps.db;
  try {
    return await withTx(
      db,
      async (tx) => {
        const meta = buildMeta(chainId, await getStatus(tx, chainId), deps);
        return fn(tx, meta);
      },
      { readOnly: true },
    );
  } catch (err) {
    if (err instanceof InputError) return inputErrorResponse(err);
    console.error(`[api] read failed: ${err instanceof Error ? err.message : String(err)}`);
    return unavailable();
  }
}

function guard(fn: () => Promise<Response>): Promise<Response> {
  return fn().catch((err) => {
    if (err instanceof InputError) return inputErrorResponse(err);
    throw err;
  });
}

const notIndexedVault = (meta: Meta) =>
  apiError(
    404,
    'vault_not_indexed',
    meta.indexedBlock ? `This vault is not in the index as of block ${meta.indexedBlock.number}. Read the chain directly.` : 'The index has no data yet. Read the chain directly.',
    meta,
  );

export const handleStatus = (req: Request, _p: Params, deps: Deps) =>
  guard(async () => {
    const chainId = parseChainId(new URL(req.url).searchParams.get('chainId'), deps.env, true);
    return read(deps, chainId, async (_tx, meta) =>
      json(
        {
          data: {
            chainId,
            headBlock: meta.headBlock,
            safeBlock: meta.safeBlock,
            indexedBlock: meta.indexedBlock?.number ?? null,
            lagSeconds: meta.lagSeconds,
            freshness: meta.freshness,
          },
          meta,
        },
        200,
        'public, max-age=5',
      ),
    );
  });

export const handleVaultsByRoot = (req: Request, _p: Params, deps: Deps) =>
  guard(async () => {
    const q = new URL(req.url).searchParams;
    const chainId = parseChainId(q.get('chainId'), deps.env);
    const root = parseRoot(q.get('root'));
    return read(deps, chainId, async (tx, meta) => {
      const list = await findVaultsByRoot(tx, chainId, root);
      return json({ data: list.map((v) => ({ chainId, ...v })), meta });
    });
  });

export const handleVault = (_req: Request, p: Params, deps: Deps) =>
  guard(async () => {
    const chainId = parseChainId(p.chainId, deps.env);
    const address = parseAddress(p.address);
    return read(deps, chainId, async (tx, meta) => {
      const v = await getVault(tx, chainId, address, deps.now);
      return v ? json({ data: v, meta }) : notIndexedVault(meta);
    });
  });

export const handleRequests = (req: Request, p: Params, deps: Deps) =>
  guard(async () => {
    const chainId = parseChainId(p.chainId, deps.env);
    const address = parseAddress(p.address);
    const q = new URL(req.url).searchParams;
    const status = parseEnum(q.get('status'), REQUEST_STATUSES, 'status');
    const cursor = parseCursor(q.get('cursor'));
    const limit = parseLimit(q.get('limit'));
    return read(deps, chainId, async (tx, meta) => {
      if (!(await getVault(tx, chainId, address))) return notIndexedVault(meta);
      const page = await listRequests(tx, chainId, address, { status, cursor, limit, now: deps.now });
      return json({ data: page.items, meta: { ...meta, nextCursor: encodeCursor(page.nextCursor) } });
    });
  });

export const handleRequest = (_req: Request, p: Params, deps: Deps) =>
  guard(async () => {
    const chainId = parseChainId(p.chainId, deps.env);
    const address = parseAddress(p.address);
    const id = parseRequestId(p.id);
    return read(deps, chainId, async (tx, meta) => {
      const r = await getRequest(tx, chainId, address, id, deps.now);
      if (r) return json({ data: r, meta });
      if (!(await getVault(tx, chainId, address))) return notIndexedVault(meta);
      return apiError(404, 'request_not_indexed', 'This request is not in the index yet. Read request(id) from the chain directly.', meta);
    });
  });

export const handleChanges = (_req: Request, p: Params, deps: Deps) =>
  guard(async () => {
    const chainId = parseChainId(p.chainId, deps.env);
    const address = parseAddress(p.address);
    return read(deps, chainId, async (tx, meta) => {
      if (!(await getVault(tx, chainId, address))) return notIndexedVault(meta);
      return json({ data: await listChanges(tx, chainId, address, deps.now), meta });
    });
  });

export const handleActivity = (req: Request, p: Params, deps: Deps) =>
  guard(async () => {
    const chainId = parseChainId(p.chainId, deps.env);
    const address = parseAddress(p.address);
    const q = new URL(req.url).searchParams;
    const cursor = parseCursor(q.get('cursor'));
    const limit = parseLimit(q.get('limit'));
    return read(deps, chainId, async (tx, meta) => {
      if (!(await getVault(tx, chainId, address))) return notIndexedVault(meta);
      const page = await listActivity(tx, chainId, address, { cursor, limit });
      return json({ data: page.items, meta: { ...meta, nextCursor: encodeCursor(page.nextCursor) } });
    });
  });

// ---------- Subscriptions (UF-19, AC-45) ----------

const SUBSCRIPTION_KEYS = new Set(['chainId', 'vault', 'channel', 'rules']);
const MAX_BODY = 4096;

export const handleCreateSubscription = (req: Request, _p: Params, deps: Deps) =>
  guard(async () => {
    if (!deps.env.telegramBot) return apiError(503, 'notifications_unavailable', 'Notifications are not configured on this deployment.');
    if (!deps.db) return unavailable();
    if (!(req.headers.get('content-type') || '').startsWith('application/json'))
      return apiError(415, 'unsupported_media_type', 'Send a JSON body.');
    const text = await req.text();
    if (text.length > MAX_BODY) return apiError(413, 'payload_too_large', 'The request body is too large.');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text);
    } catch {
      throw new InputError('The body is not valid JSON.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('The body must be a JSON object.');
    // Strict allowlist: anything else (a seed, signature, passphrase, or key) is rejected, never stored.
    for (const k of Object.keys(body)) if (!SUBSCRIPTION_KEYS.has(k)) throw new InputError(`Unknown field "${k}".`);
    const chainId = parseChainId(typeof body.chainId === 'number' ? String(body.chainId) : String(body.chainId ?? ''), deps.env);
    const vault = parseAddress(typeof body.vault === 'string' ? body.vault : null, 'vault');
    if (body.channel !== 'telegram') throw new InputError('channel must be "telegram".');
    const rules = parseRules(body.rules);
    if (!rules.ok) throw new InputError(`rules: ${rules.error}`);
    const db = deps.db;

    let known = false;
    try {
      known = await withTx(db, async (tx) => (await getVault(tx, chainId, vault)) !== null, { readOnly: true });
    } catch {
      return unavailable();
    }
    if (!known) return apiError(404, 'vault_not_indexed', 'This vault is not in the index yet.');
    const created = await createSubscription(db, { chainId, vault, channel: 'telegram', rules: rules.rules, now: deps.now });
    return json(
      {
        data: {
          id: created.id,
          // One one-time token behind both links, each marked with the chat type it is valid in. The webhook
          // ignores a link sent from the other chat type without using it up: Telegram Desktop can auto-send
          // a startgroup payload in the private chat with the bot before the group gets it.
          startLink: `https://t.me/${deps.env.telegramBot}?start=${START_PREFIX.private}${created.startToken}`,
          startGroupLink: `https://t.me/${deps.env.telegramBot}?startgroup=${START_PREFIX.group}${created.startToken}`,
          startLinkExpiresAt: created.startTokenExpiresAt.toISOString(),
          managementToken: created.managementToken,
        },
      },
      201,
    );
  });

export const handleDeleteSubscription = (req: Request, p: Params, deps: Deps) =>
  guard(async () => {
    if (!deps.db) return unavailable();
    const id = p.id ?? '';
    const auth = req.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(token))
      return apiError(404, 'not_found', 'No active subscription matches this id and token.');
    const ok = await unsubscribe(deps.db, { id, managementToken: token, now: deps.now });
    return ok ? new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } }) : apiError(404, 'not_found', 'No active subscription matches this id and token.');
  });
