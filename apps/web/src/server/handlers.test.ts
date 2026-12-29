import { tables, withTx, type DbHandle } from '@qeep/db';
import { createTestDb } from '@qeep/db/testing';
import { Indexer } from '@qeep/indexer';
import { BACKUP_2, DEST_1, INDEXER_CONFIG, ROOT_1, VAULT_A, VAULT_B, basicLifecycle, newChain } from '@qeep/indexer/fixtures';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rateLimit, readEnv, resetRateLimits, type Deps } from './api';
import { resetSharedRateLimits, sharedRateLimit } from './limiter';
import {
  handleActivity,
  handleChanges,
  handleCreateSubscription,
  handleDeleteSubscription,
  handleRequest,
  handleRequests,
  handleStatus,
  handleVault,
  handleVaultsByRoot,
} from './handlers';

const CHAIN = INDEXER_CONFIG.chainId;
const env = readEnv({ API_CHAIN_IDS: `${CHAIN},46630`, API_STALE_AFTER_SECONDS: '30', API_STATUS_MAX_AGE_SECONDS: '60' });
let h: DbHandle;
let indexedAt: Date;

beforeAll(async () => {
  h = await createTestDb();
  const chain = basicLifecycle(newChain());
  await new Indexer(h, chain, INDEXER_CONFIG).runUntilIdle();
  indexedAt = new Date(chain.timeOf(chain.headNumber) * 1000);
  // Pretend the indexer just reported (fixture block times are in the past).
  await withTx(h, (tx) => tx.update(tables.indexerStatus).set({ updatedAt: indexedAt }));
});
afterAll(async () => {
  await h?.close();
});
beforeEach(() => resetRateLimits());

const deps = (over: Partial<Deps> = {}): Deps => ({ db: h, now: new Date(indexedAt.getTime() + 10_000), env, ...over });
const get = (path: string) => new Request(`http://localhost${path}`);
async function body(res: Response) {
  return { status: res.status, headers: res.headers, json: res.status === 204 ? null : await res.json() };
}

describe('GET /api/v1/status', () => {
  it('reports a fresh, simulated index with the observed block', async () => {
    const r = await body(await handleStatus(get(`/api/v1/status?chainId=${CHAIN}`), {}, deps()));
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('public, max-age=5');
    expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(r.json.data).toMatchObject({ chainId: CHAIN, indexedBlock: 17, lagSeconds: 10, freshness: 'fresh' });
    expect(r.json.meta).toMatchObject({ simulated: true, provisionalAbi: false, freshness: 'fresh', indexedBlock: { number: 17 } });
  });

  it('turns stale when the lag passes 30 s or the indexer stops reporting', async () => {
    let r = await body(await handleStatus(get(`/api/v1/status?chainId=${CHAIN}`), {}, deps({ now: new Date(indexedAt.getTime() + 31_000) })));
    expect(r.json.meta.freshness).toBe('stale');
    await withTx(h, (tx) => tx.update(tables.indexerStatus).set({ updatedAt: new Date(indexedAt.getTime() - 120_000) }));
    r = await body(await handleStatus(get(`/api/v1/status?chainId=${CHAIN}`), {}, deps()));
    expect(r.json.meta).toMatchObject({ freshness: 'stale', lagSeconds: 10, statusAgeSeconds: 130 });
    await withTx(h, (tx) => tx.update(tables.indexerStatus).set({ updatedAt: indexedAt }));
  });

  it('reports unknown freshness for an empty index and 503 without a database', async () => {
    // Chain 46630 is served but has no indexed data (one live test database at a time, DR-30).
    const r = await body(await handleStatus(get('/api/v1/status?chainId=46630'), {}, deps()));
    expect(r.status).toBe(200);
    expect(r.json.meta).toMatchObject({ freshness: 'unknown', indexedBlock: null, simulated: false });
    const u = await body(await handleStatus(get('/api/v1/status'), {}, deps({ db: null })));
    expect(u.status).toBe(503);
    expect(u.json.error.code).toBe('source_unavailable');
  });

  it('returns 503 when the database fails', async () => {
    const broken = { ...h, db: { transaction: async () => Promise.reject(new Error('connection refused')) } } as unknown as DbHandle;
    const r = await body(await handleStatus(get(`/api/v1/status?chainId=${CHAIN}`), {}, deps({ db: broken })));
    expect(r.status).toBe(503);
    expect(JSON.stringify(r.json)).not.toContain('connection refused');
  });

  it('rejects chains this deployment does not serve', async () => {
    const r = await body(await handleStatus(get('/api/v1/status?chainId=1'), {}, deps()));
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('unsupported_chain');
  });
});

describe('vault reads', () => {
  it('finds every vault sharing a root, and returns an empty list for an unknown root', async () => {
    let r = await body(await handleVaultsByRoot(get(`/api/v1/vaults?chainId=${CHAIN}&root=${ROOT_1}`), {}, deps()));
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.json.data.map((v: { address: string }) => v.address)).toEqual([VAULT_A, VAULT_B]);
    r = await body(await handleVaultsByRoot(get(`/api/v1/vaults?chainId=${CHAIN}&root=0x${'99'.repeat(32)}`), {}, deps()));
    expect(r.status).toBe(200);
    expect(r.json.data).toEqual([]);
    r = await body(await handleVaultsByRoot(get(`/api/v1/vaults?chainId=${CHAIN}&root=0x12`), {}, deps()));
    expect(r.status).toBe(400);
  });

  it('returns indexed configuration and counts', async () => {
    const r = await body(await handleVault(get('/'), { chainId: String(CHAIN), address: VAULT_A.toUpperCase().replace('0X', '0x') }, deps()));
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({
      address: VAULT_A,
      backup: BACKUP_2,
      defaultDripSeconds: 86400,
      requestEpoch: 1,
      keysLeft: 1018,
      keysTotal: 1024,
      openRequests: 0,
      pendingChanges: 1,
    });
  });

  it('distinguishes a vault that is not indexed', async () => {
    const r = await body(await handleVault(get('/'), { chainId: String(CHAIN), address: `0x${'ab'.repeat(20)}` }, deps()));
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('vault_not_indexed');
    expect(r.json.meta.indexedBlock.number).toBe(17);
    const bad = await body(await handleVault(get('/'), { chainId: String(CHAIN), address: '0x1234' }, deps()));
    expect(bad.status).toBe(400);
  });
});

describe('requests', () => {
  const p = { chainId: String(CHAIN), address: VAULT_A };

  it('pages newest first with an opaque cursor and exact amounts', async () => {
    const first = await body(await handleRequests(get('/x?limit=3'), p, deps()));
    expect(first.json.data.map((r: { requestId: string }) => r.requestId)).toEqual(['4', '3', '2']);
    expect(first.json.data[1]).toMatchObject({ amount: '2000000000000000000', status: 'cancelled', closedVia: 'spill', to: DEST_1 });
    const next = first.json.meta.nextCursor;
    expect(typeof next).toBe('string');
    const second = await body(await handleRequests(get(`/x?limit=3&cursor=${next}`), p, deps()));
    expect(second.json.data.map((r: { requestId: string }) => r.requestId)).toEqual(['1']);
    expect(second.json.meta.nextCursor).toBeNull();
  });

  it('filters by status, deriving ready from time', async () => {
    const pb = { chainId: String(CHAIN), address: VAULT_B };
    let r = await body(await handleRequests(get('/x?status=pending'), pb, deps()));
    expect(r.json.data.map((x: { status: string }) => x.status)).toEqual(['pending']);
    const later = deps({ now: new Date(indexedAt.getTime() + 2 * 86_400_000) });
    r = await body(await handleRequests(get('/x?status=ready'), pb, later));
    expect(r.json.data.map((x: { status: string }) => x.status)).toEqual(['ready']);
    expect(r.json.meta.freshness).toBe('stale');
    r = await body(await handleRequests(get('/x?status=executed'), p, deps()));
    expect(r.json.data.map((x: { requestId: string }) => x.requestId)).toEqual(['1']);
    r = await body(await handleRequests(get('/x?status=open'), p, deps()));
    expect(r.json.data).toEqual([]);
  });

  it('validates query parameters', async () => {
    for (const q of ['?status=bogus', '?limit=0', '?limit=101', '?cursor=%%%', `?cursor=${Buffer.from('x.y').toString('base64url')}`]) {
      const r = await body(await handleRequests(get(`/x${q}`), p, deps()));
      expect(r.status, q).toBe(400);
      expect(r.json.error.code).toBe('invalid_param');
    }
  });

  it('returns a request detail or request_not_indexed', async () => {
    let r = await body(await handleRequest(get('/'), { ...p, id: '2' }, deps()));
    expect(r.json.data).toMatchObject({ requestId: '2', status: 'cancelled', closedVia: 'cancel_addr' });
    r = await body(await handleRequest(get('/'), { ...p, id: '77' }, deps()));
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('request_not_indexed');
    r = await body(await handleRequest(get('/'), { ...p, id: (2n ** 256n).toString() }, deps()));
    expect(r.status).toBe(400);
  });
});

describe('changes and activity', () => {
  const p = { chainId: String(CHAIN), address: VAULT_A };

  it('lists changes with their status', async () => {
    const r = await body(await handleChanges(get('/'), p, deps()));
    expect(r.json.data.map((c: { kind: string; status: string }) => `${c.kind}:${c.status}`)).toEqual(['TK_ADD:pending', 'BACKUP:applied']);
    expect(r.json.data[1].data).toMatchObject({ address: BACKUP_2 });
  });

  it('pages activity across every event, including deposits', async () => {
    const seen: string[] = [];
    let cursor = '';
    for (let i = 0; i < 20; i++) {
      const r = await body(await handleActivity(get(`/x?limit=4${cursor ? `&cursor=${cursor}` : ''}`), p, deps()));
      seen.push(...r.json.data.map((a: { kind: string }) => a.kind));
      if (!r.json.meta.nextCursor) break;
      cursor = r.json.meta.nextCursor;
    }
    expect(seen[0]).toBe('spill_asset');
    expect(seen.at(-1)).toBe('created');
    expect(seen.filter((k) => k === 'deposit')).toHaveLength(2);
    expect(seen).toHaveLength(22); // every vault A event in the fixture, blocks 1..11
  });
});

describe('subscriptions', () => {
  const withBot = () => deps({ env: { ...env, telegramBot: 'qeep_test_bot' } });
  const post = (b: unknown) => new Request('http://localhost/api/v1/subscriptions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

  it('is unavailable until a bot is configured (DR-44)', async () => {
    const r = await body(await handleCreateSubscription(post({ chainId: CHAIN, vault: VAULT_A, channel: 'telegram', rules: { all: true } }), {}, deps()));
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe('notifications_unavailable');
  });

  it('rejects unknown fields, so key material is never accepted', async () => {
    const r = await body(await handleCreateSubscription(post({ chainId: CHAIN, vault: VAULT_A, channel: 'telegram', rules: { all: true }, seed: 'abandon abandon' }), {}, withBot()));
    expect(r.status).toBe(400);
    expect(r.json.error.message).toContain('Unknown field');
    const rows = await withTx(h, (tx) => tx.select().from(tables.notificationSubscription));
    expect(JSON.stringify(rows)).not.toContain('abandon');
  });

  it('creates an unverified subscription and deletes it with the management token', async () => {
    const r = await body(await handleCreateSubscription(post({ chainId: CHAIN, vault: VAULT_A, channel: 'telegram', rules: { newDestination: true } }), {}, withBot()));
    expect(r.status).toBe(201);
    expect(r.json.data.startLink).toMatch(/^https:\/\/t\.me\/qeep_test_bot\?start=p[A-Za-z0-9_-]{43}$/);
    expect(r.json.data.startGroupLink).toMatch(/^https:\/\/t\.me\/qeep_test_bot\?startgroup=g[A-Za-z0-9_-]{43}$/);
    const [row] = (await withTx(h, (tx) => tx.select().from(tables.notificationSubscription))).filter((x) => x.id === r.json.data.id);
    expect(row).toMatchObject({ targetCiphertext: null, verifiedAt: null, channel: 'telegram' });

    const del = (token: string) =>
      handleDeleteSubscription(new Request('http://localhost/', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }), { id: r.json.data.id }, deps());
    expect((await del('x'.repeat(43))).status).toBe(404);
    expect((await del(r.json.data.managementToken)).status).toBe(204);
    expect((await del(r.json.data.managementToken)).status).toBe(404);
  });

  it('refuses vaults that are not indexed and invalid rules', async () => {
    let r = await body(await handleCreateSubscription(post({ chainId: CHAIN, vault: `0x${'cd'.repeat(20)}`, channel: 'telegram', rules: { all: true } }), {}, withBot()));
    expect(r.status).toBe(404);
    r = await body(await handleCreateSubscription(post({ chainId: CHAIN, vault: VAULT_A, channel: 'telegram', rules: {} }), {}, withBot()));
    expect(r.status).toBe(400);
  });
});

describe('rate limiting', () => {
  it('returns 429 with Retry-After past the per-minute limit', () => {
    const e = { ...env, rateLimitPerMinute: 2 };
    const req = new Request('http://localhost/', { headers: { 'x-forwarded-for': '203.0.113.9' } });
    expect(rateLimit(req, e, 1000)).toBeNull();
    expect(rateLimit(req, e, 2000)).toBeNull();
    const limited = rateLimit(req, e, 3000)!;
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('58');
    expect(rateLimit(req, e, 61_001)).toBeNull();
  });

  it('shares the limit between server instances, separately per scope, and stores no IP address', async () => {
    const e = { ...env, rateLimitPerMinute: 25, writeLimitPerMinute: 2 };
    const req = new Request('http://localhost/', { headers: { 'x-forwarded-for': '203.0.113.77' } });
    const t = Date.parse('2026-12-22T10:00:10Z');
    const hit = (scope: 'read' | 'write', at = t) => sharedRateLimit(req, e, h, scope, at);
    resetSharedRateLimits();
    for (let i = 0; i < 20; i++) expect(await hit('read')).toBeNull();
    resetSharedRateLimits(); // the next requests land on another instance
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await hit('read'))?.status ?? 200);
    expect(statuses.slice(0, 9)).toEqual(Array(9).fill(200));
    expect(statuses.slice(9)).toEqual([429, 429, 429]);

    expect(await hit('write')).toBeNull();
    resetSharedRateLimits();
    expect(await hit('write')).toBeNull();
    const limited = (await hit('write'))!;
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('50');
    expect(await hit('write', t + 60_000)).toBeNull();

    const stored = await withTx(h, (tx) => tx.select().from(tables.apiRateWindow));
    expect(stored.length).toBeGreaterThan(0);
    expect(JSON.stringify(stored)).not.toContain('203.0.113');
  });

  it('still enforces the limit when every database round trip takes 250 ms', async () => {
    resetSharedRateLimits();
    const wait = () => new Promise((r) => setTimeout(r, 250));
    const db = new Proxy(h.db, {
      get(t, k) {
        if (k === 'execute') return async (q: never) => (await wait(), t.execute(q));
        // A transaction adds BEGIN, SET LOCAL, and COMMIT to its statements.
        if (k === 'transaction') return async (fn: never) => (await wait(), await wait(), await wait(), await wait(), t.transaction(fn));
        return Reflect.get(t, k, t);
      },
    });
    const req = new Request('http://localhost/', { headers: { 'x-forwarded-for': '203.0.113.79' } });
    const e = { ...env, writeLimitPerMinute: 2 };
    const at = Date.parse('2026-12-22T11:00:00Z');
    const started = performance.now();
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await sharedRateLimit(req, e, { ...h, db }, 'write', at))?.status ?? 200);
    expect(statuses).toEqual([200, 200, 429]);
    expect(performance.now() - started).toBeLessThan(2000); // one round trip each, plus one prune
  });

  it('lets requests through when the shared counters cannot be reached', async () => {
    resetSharedRateLimits();
    const req = new Request('http://localhost/', { headers: { 'x-forwarded-for': '203.0.113.78' } });
    const broken = { ...h, schema: 'missing_schema' };
    for (let i = 0; i < 3; i++) expect(await sharedRateLimit(req, { ...env, writeLimitPerMinute: 10 }, broken, 'write')).toBeNull();
  });
});
