import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  assertChainIsolated,
  createSubscription,
  decryptTarget,
  describeTarget,
  encryptTarget,
  evaluateRules,
  loadServiceEnv,
  parseRules,
  parseTargetKey,
  rows,
  tables,
  unsubscribe,
  verifySubscription,
  withTx,
  type DbHandle,
} from '../src/index';
import { MIGRATIONS_FOLDER, assertResettable } from '../src/migrate-lib';
import { createTestDb, remigrate, TEST_SCHEMA } from '../src/testing';

const KEY = parseTargetKey(Buffer.alloc(32, 7).toString('base64'))!;
const VAULT = '0x1111111111111111111111111111111111111111';
let h: DbHandle;

beforeAll(async () => {
  h = await createTestDb();
});
afterAll(async () => {
  await h?.close();
});

describe('assertChainIsolated', () => {
  const seed = (chainId: number) => withTx(h, (tx) => tx.insert(tables.indexerStatus).values({ chainId, sourceKind: 'rpc', headBlock: 1, safeBlock: 1, updatedAt: new Date() }));
  afterEach(() => withTx(h, (tx) => tx.delete(tables.indexerStatus)));

  it('keeps mainnet apart from every other chain, in both directions', async () => {
    await assertChainIsolated(h, 4663);
    await seed(46630);
    await assertChainIsolated(h, 46630);
    await assertChainIsolated(h, 31337);
    await expect(assertChainIsolated(h, 4663)).rejects.toThrow(/already holds chain 46630/);
  });

  it('refuses testnet on a mainnet schema', async () => {
    await seed(4663);
    await assertChainIsolated(h, 4663);
    await expect(assertChainIsolated(h, 46630)).rejects.toThrow(/already holds chain 4663/);
  });
});

describe('withTx on pooled connections', () => {
  const dead = Object.assign(new Error('Connection terminated unexpectedly'));
  const fakePool = (deadBegins: number, failOn = 'begin') => {
    const log: string[] = [];
    let taken = 0;
    const connect = async () => {
      const broken = taken++ < deadBegins;
      return {
        query: async (q: { text: string }) => {
          if (broken && q.text.startsWith(failOn)) throw dead;
          log.push(q.text);
          return { rows: [] };
        },
        on: () => undefined,
        off: () => undefined,
        release: (destroy?: boolean) => void log.push(destroy ? 'destroy' : 'release'),
      };
    };
    return { log, h: { schema: 'qeep_test', kind: 'pg', pool: { connect } } as unknown as DbHandle };
  };

  it('replaces connections that died while idle and returns every one of them', async () => {
    const { h, log } = fakePool(3);
    let runs = 0;
    await expect(withTx(h, async () => ++runs)).resolves.toBe(1);
    expect(runs).toBe(1);
    expect(log).toEqual(['destroy', 'destroy', 'destroy', 'begin', 'SET LOCAL search_path TO "qeep_test"', 'commit', 'release']);
  });

  it('gives up after a few tries and never repeats work that already started', async () => {
    const all = fakePool(99);
    await expect(withTx(all.h, async () => 1)).rejects.toThrow();
    expect(all.log).toEqual(Array(6).fill('destroy'));
    const late = fakePool(99, 'commit');
    let runs = 0;
    await expect(withTx(late.h, async () => ++runs)).rejects.toThrow();
    expect(runs).toBe(1);
  });
});

describe('loadServiceEnv', () => {
  it('refuses a missing file and a shell that already has values', () => {
    expect(() => loadServiceEnv('DATABASE_URL', { QEEP_ENV_FILE: 'services/.env.none.local' } as never)).toThrow(/not found/);
    expect(() => loadServiceEnv('DATABASE_URL', { QEEP_ENV_FILE: 'package.json', DATABASE_URL: 'x' } as never)).toThrow(/new terminal/);
  });
});

describe('migrations', () => {
  it('applies from an empty schema and creates every table', async () => {
    const list = await withTx(h, (tx) =>
      rows<{ table_name: string }>(tx, sql`SELECT table_name FROM information_schema.tables WHERE table_schema = ${TEST_SCHEMA} ORDER BY table_name`),
    );
    expect(list.map((r) => r.table_name)).toEqual([
      '__qeep_migrations',
      'api_rate_window',
      'indexed_block',
      'indexer_checkpoint',
      'indexer_status',
      'notification_outbox',
      'notification_subscription',
      'pending_change',
      'timekeeper_action',
      'vault',
      'vault_event',
      'vault_timekeeper',
      'withdrawal_request',
      'worker_cursor',
    ]);
  });

  it('re-running migrations is a no-op', async () => {
    await remigrate(h);
    const [r] = await withTx(h, (tx) => rows<{ n: number }>(tx, sql`SELECT count(*)::int AS n FROM __qeep_migrations`));
    expect(Number(r.n)).toBe(readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith('.sql')).length);
  });

  it('migration SQL is schema-neutral (no hard-coded public schema)', () => {
    for (const f of readdirSync(MIGRATIONS_FOLDER).filter((x) => x.endsWith('.sql'))) {
      expect(readFileSync(join(MIGRATIONS_FOLDER, f), 'utf8')).not.toMatch(/"public"\./);
    }
  });

  it('only the qeep_test schema may be reset', () => {
    expect(() => assertResettable('qeep_test')).not.toThrow();
    for (const s of ['qeep', 'public', 'qeep_dev', 'auth']) expect(() => assertResettable(s)).toThrow(/Refusing/);
  });
});

describe('constraints', () => {
  const base = {
    chainId: 31337,
    vault: VAULT,
    requestId: '1',
    asset: '0x0000000000000000000000000000000000000000',
    toAddr: '0x2222222222222222222222222222222222222222',
    amount: '1',
    executeAfter: new Date(),
    epoch: 0,
    status: 'pending',
    createdBlock: 1,
    createdLogIndex: 0,
    createdTx: `0x${'ab'.repeat(32)}`,
    updatedBlock: 1,
  };
  const reject = async (values: Partial<typeof base> & Record<string, unknown>) => {
    await expect(withTx(h, (tx) => tx.insert(tables.withdrawalRequest).values({ ...base, ...values } as never))).rejects.toThrow();
  };

  it('rejects malformed addresses, negative amounts, unknown statuses, and inconsistent closure', async () => {
    await reject({ toAddr: '0xABC' });
    await reject({ toAddr: '0x2222222222222222222222222222222222222Z22' });
    await reject({ amount: '-1' });
    await reject({ status: 'ready' });
    await reject({ status: 'cancelled' });
    await reject({ closedVia: 'qkey' });
  });

  it('stores uint256 amounts exactly', async () => {
    const max = (2n ** 256n - 1n).toString();
    await withTx(h, (tx) => tx.insert(tables.withdrawalRequest).values({ ...base, requestId: '99', amount: max }));
    const [r] = await withTx(h, (tx) => rows<{ amount: string }>(tx, sql`SELECT amount::text AS amount FROM withdrawal_request WHERE request_id = 99`));
    expect(r.amount).toBe(max);
  });

  it('a target can only be stored after verification, and never after deletion', async () => {
    const insert = (v: Record<string, unknown>) =>
      withTx(h, (tx) =>
        tx.insert(tables.notificationSubscription).values({ chainId: 31337, vault: VAULT, channel: 'test', rules: { all: true }, managementTokenHash: 'x', ...v } as never),
      );
    await expect(insert({ targetCiphertext: 'v1.a.b.c', targetKeyId: 'k' })).rejects.toThrow();
    await expect(insert({ targetCiphertext: 'v1.a.b.c', targetKeyId: 'k', verifiedAt: new Date(), deletedAt: new Date() })).rejects.toThrow();
  });
});

describe('target encryption and subscriptions (AC-45)', () => {
  it('round-trips and binds the ciphertext to the subscription id', () => {
    const sealed = encryptTarget(KEY, 'chat:123456789', 'sub-a');
    expect(sealed).not.toContain('123456789');
    expect(decryptTarget(KEY, sealed, 'sub-a')).toBe('chat:123456789');
    expect(() => decryptTarget(KEY, sealed, 'sub-b')).toThrow();
    expect(() => parseTargetKey(Buffer.alloc(16).toString('base64'))).toThrow();
  });

  it('stores no target before verification, encrypts after, and removes it on unsubscribe', async () => {
    const now = new Date('2026-12-11T10:00:00Z');
    const created = await createSubscription(h, { chainId: 31337, vault: VAULT, channel: 'test', rules: { all: true }, now });
    const read = () => withTx(h, async (tx) => (await tx.select().from(tables.notificationSubscription)).find((r) => r.id === created.id)!);

    let row = await read();
    expect(row.targetCiphertext).toBeNull();
    expect(row.startTokenHash).not.toBe(created.startToken);
    expect(row.managementTokenHash).not.toBe(created.managementToken);

    expect(await verifySubscription(h, KEY, { startToken: 'wrong', target: 'chat:1', now })).toEqual({ ok: false, reason: 'invalid' });
    const late = new Date(now.getTime() + 31 * 60 * 1000);
    expect(await verifySubscription(h, KEY, { startToken: created.startToken, target: 'chat:1', now: late })).toEqual({ ok: false, reason: 'expired' });
    expect(await verifySubscription(h, KEY, { startToken: created.startToken, target: 'chat:987654321', now })).toEqual({ ok: true, id: created.id });

    row = await read();
    expect(row.verifiedAt).not.toBeNull();
    expect(row.startTokenHash).toBeNull();
    expect(JSON.stringify(row)).not.toContain('987654321');
    expect(decryptTarget(KEY, row.targetCiphertext!, row.id)).toBe('chat:987654321');
    // A start link works once.
    expect((await verifySubscription(h, KEY, { startToken: created.startToken, target: 'chat:2', now })).ok).toBe(false);

    expect(await unsubscribe(h, { id: created.id, managementToken: 'wrong' })).toBe(false);
    expect(await unsubscribe(h, { id: created.id, managementToken: created.managementToken })).toBe(true);
    row = await read();
    expect(row.targetCiphertext).toBeNull();
    expect(row.targetKeyId).toBeNull();
    expect(row.deletedAt).not.toBeNull();
    expect(await unsubscribe(h, { id: created.id, managementToken: created.managementToken })).toBe(false);
  });
});

describe('rules', () => {
  const at = new Date('2026-12-11T03:00:00Z');
  const eth = '0x0000000000000000000000000000000000000000';

  it('validates input strictly', () => {
    expect(parseRules({}).ok).toBe(false);
    expect(parseRules({ all: true, seed: 'x' }).ok).toBe(false);
    expect(parseRules({ amountAbove: { [eth]: '1.5' } }).ok).toBe(false);
    expect(parseRules({ outsideHoursUtc: { start: 8, end: 8 } }).ok).toBe(false);
    expect(parseRules({ all: true }, { allowAll: false }).ok).toBe(false);
    expect(parseRules({ newDestination: true, amountAbove: { [eth.toUpperCase().replace('0X', '0x')]: '100' } })).toEqual({
      ok: true,
      rules: { newDestination: true, amountAbove: { [eth]: '100' } },
    });
  });

  it('evaluates with exact amounts and UTC windows', () => {
    const r = { newDestination: true, amountAbove: { [eth]: '1000000000000000000' }, outsideHoursUtc: { start: 8, end: 22 } };
    expect(evaluateRules(r, { asset: eth, amount: 10n ** 18n, newDestination: false, at: new Date('2026-12-11T12:00:00Z') })).toEqual([]);
    expect(evaluateRules(r, { asset: eth, amount: 10n ** 18n + 1n, newDestination: true, at })).toEqual(['new_destination', 'amount_above', 'outside_hours']);
    expect(evaluateRules({ outsideHoursUtc: { start: 22, end: 6 } }, { asset: eth, amount: 1n, newDestination: false, at })).toEqual([]);
  });
});

describe('target description', () => {
  it('identifies Supabase projects without exposing the password', () => {
    const d = describeTarget('postgresql://postgres:secret@db.abcdefghij.supabase.co:5432/postgres');
    expect(d).toMatchObject({ supabaseRef: 'abcdefghij', pooler: 'direct' });
    expect(JSON.stringify(d)).not.toContain('secret');
    const p = describeTarget('postgresql://postgres.abcdefghij:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres');
    expect(p).toMatchObject({ supabaseRef: 'abcdefghij', pooler: 'transaction' });
    expect(JSON.stringify(p)).not.toContain('secret');
  });
});
