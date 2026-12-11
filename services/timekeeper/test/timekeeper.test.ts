import { createSubscription, parseTargetKey, tables, unsubscribe, verifySubscription, withTx, type DbHandle, type Rules } from '@qeep/db';
import { createTestDb } from '@qeep/db/testing';
import { CANCEL_ONLY, DEST_1, DEST_2, ETH, INDEXER_CONFIG, ONE_ETH, ROOT_1, TK_BOT, TK_HUMAN, VAULT_A, VAULT_B, VIA, ev, newChain } from '@qeep/indexer/fixtures';
import { Indexer, type FixtureChain } from '@qeep/indexer';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { MockTransport, TransportError, deliverDue, planNotifications, retryDelayMs, formatMessage } from '../src/index';

const KEY = parseTargetKey(Buffer.alloc(32, 9).toString('base64'))!;
const handles: DbHandle[] = [];
afterEach(async () => {
  while (handles.length) await handles.pop()!.close();
});

const CHAIN = INDEXER_CONFIG.chainId;
const DAY = 86_400n;
/** Jobs planned "before" every fixture delivery time used below. */
const PLAN_NOW = () => new Date("2026-01-01T00:00:00Z");

interface Setup {
  h: DbHandle;
  chain: FixtureChain;
  ix: Indexer;
  subs: Record<string, { id: string; managementToken: string; target: string }>;
  /** Wall-clock times relative to the fixture chain. */
  at: (block: number, plusSeconds?: number) => Date;
}

async function subscribe(h: DbHandle, vault: string, rules: Rules, target: string | null) {
  const c = await createSubscription(h, { chainId: CHAIN, vault, channel: 'test', rules, now: new Date('2026-12-01T00:00:00Z') });
  if (target) expect(await verifySubscription(h, KEY, { startToken: c.startToken, target, now: new Date('2026-12-01T00:10:00Z') })).toMatchObject({ ok: true });
  return { id: c.id, managementToken: c.managementToken, target: target ?? '' };
}

/** Vault A (Timekeepers: human + bot), vault B (human only); two requests on A, one on B. */
async function setup(): Promise<Setup> {
  const h = await createTestDb();
  handles.push(h);
  const chain = newChain();
  const t = (n: number) => BigInt(chain.timeOf(n));
  chain.mine([ev.vaultCreated(VAULT_A, ROOT_1, [TK_HUMAN, TK_BOT]), ev.vaultCreated(VAULT_B, ROOT_1, [TK_HUMAN])]); // 1
  chain.mine([ev.request(VAULT_A, 1n, ETH, DEST_1, ONE_ETH, t(2) + DAY)]); // 2: new destination
  chain.mine([ev.request(VAULT_A, 2n, ETH, DEST_1, 50n * ONE_ETH, t(3) + DAY)]); // 3: same destination, large amount
  chain.mine([ev.request(VAULT_B, 1n, ETH, DEST_2, ONE_ETH, t(4) + DAY)]); // 4
  chain.mineEmpty(2);
  const ix = new Indexer(h, chain, INDEXER_CONFIG);
  await ix.runUntilIdle();
  const subs = {
    all: await subscribe(h, VAULT_A, { all: true }, 'chat:1111111111'),
    newDest: await subscribe(h, VAULT_A, { newDestination: true }, 'chat:2222222222'),
    big: await subscribe(h, VAULT_A, { amountAbove: { [ETH]: (10n * ONE_ETH).toString() } }, 'chat:3333333333'),
    unverified: await subscribe(h, VAULT_A, { all: true }, null),
    vaultB: await subscribe(h, VAULT_B, { all: true }, 'chat:4444444444'),
  };
  const at = (block: number, plus = 0) => new Date((chain.timeOf(block) + plus) * 1000);
  return { h, chain, ix, subs, at };
}

const outbox = (h: DbHandle) => withTx(h, (tx) => tx.select().from(tables.notificationOutbox).orderBy(tables.notificationOutbox.id));

describe('planning (AC-19, local transport part)', () => {
  it('creates exactly one job per matching verified subscription per request, and none on replay', async () => {
    const { h, subs } = await setup();
    const p1 = await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    expect(p1).toMatchObject({ events: 3, jobs: 5 });
    const jobs = await outbox(h);
    const bySub = (id: string) => jobs.filter((j) => j.subscriptionId === id).map((j) => j.requestId);
    expect(bySub(subs.all.id)).toEqual(['1', '2']);
    expect(bySub(subs.newDest.id)).toEqual(['1']);
    expect(bySub(subs.big.id)).toEqual(['2']);
    expect(bySub(subs.unverified.id)).toEqual([]);
    expect(bySub(subs.vaultB.id)).toEqual(['1']);

    expect(await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN })).toMatchObject({ events: 0, jobs: 0 });
    // Even with the cursor reset, the (subscription, event) key prevents duplicates.
    await withTx(h, (tx) => tx.update(tables.workerCursor).set({ lastSeq: 0 }));
    expect(await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN })).toMatchObject({ events: 3, jobs: 0 });
    expect(await outbox(h)).toHaveLength(5);
  });

  it('payloads hold public data and a deep link only', async () => {
    const { h, subs } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN, linkOrigin: 'https://app.example' });
    const [job] = (await outbox(h)).filter((j) => j.subscriptionId === subs.all.id);
    expect(job.payload).toMatchObject({
      chainId: CHAIN,
      vault: VAULT_A,
      requestId: '1',
      asset: ETH,
      amount: ONE_ETH.toString(),
      to: DEST_1,
      link: `https://app.example/app/v/${CHAIN}/${VAULT_A}/withdrawals/1`,
    });
    const text = JSON.stringify(await outbox(h));
    for (const s of Object.values(subs)) if (s.target) expect(text).not.toContain(s.target);
  });

  it('records one flag intent per request only when rules match and the bot is an active Timekeeper', async () => {
    const { h } = await setup();
    const cfg = { chainId: CHAIN, botAddress: TK_BOT, flagRules: { newDestination: true, amountAbove: { [ETH]: (10n * ONE_ETH).toString() } } };
    expect(await planNotifications(h, { ...cfg, now: PLAN_NOW })).toMatchObject({ intents: 2 });
    const intents = await withTx(h, (tx) => tx.select().from(tables.timekeeperAction));
    expect(intents.map((i) => [i.vault, i.requestId, i.rule, i.status])).toEqual([
      [VAULT_A, '1', 'new_destination', 'intent_recorded'],
      [VAULT_A, '2', 'amount_above', 'intent_recorded'],
    ]);
    // Vault B: matching rule (new destination) but the bot is not its Timekeeper.
    await withTx(h, (tx) => tx.update(tables.workerCursor).set({ lastSeq: 0 }));
    expect(await planNotifications(h, { ...cfg, now: PLAN_NOW })).toMatchObject({ intents: 0 });
  });
});

describe('delivery', () => {
  it('sends each job once with a stable idempotency key and the decrypted target', async () => {
    const { h, subs, at } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    const t = new MockTransport();
    const r = await deliverDue(h, t, { key: KEY, now: () => at(4, 60) });
    expect(r).toEqual({ sent: 5, retried: 0, dropped: 0, skipped: 0 });
    expect(new Set(t.sent.map((s) => s.idempotencyKey)).size).toBe(5);
    expect(t.sent.filter((s) => s.target === subs.all.target)).toHaveLength(2);
    expect(t.sent.every((s) => s.requestStatus === 'pending')).toBe(true);
    expect(await deliverDue(h, t, { key: KEY, now: () => at(4, 120) })).toEqual({ sent: 0, retried: 0, dropped: 0, skipped: 0 });
    expect(formatMessage(t.sent[0].payload, 'pending')).not.toContain(subs.all.target);
  });

  it('retries with backoff, then succeeds', async () => {
    const { h, subs, at } = await setup();
    await withTx(h, (tx) => tx.update(tables.notificationSubscription).set({ deletedAt: new Date(), targetCiphertext: null, targetKeyId: null }).where(eq(tables.notificationSubscription.id, subs.newDest.id)));
    await withTx(h, (tx) => tx.delete(tables.notificationSubscription).where(eq(tables.notificationSubscription.id, subs.big.id)));
    await withTx(h, (tx) => tx.delete(tables.notificationSubscription).where(eq(tables.notificationSubscription.id, subs.vaultB.id)));
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    expect(await outbox(h)).toHaveLength(2);

    const t = new MockTransport();
    t.queue(new Error('network down'), new Error('network down'), new Error('timeout'), new Error('timeout'));
    const base = at(4, 60);
    const cfg = { key: KEY, baseDelayMs: 1000, rand: () => 1 };
    expect(await deliverDue(h, t, { ...cfg, now: () => base })).toMatchObject({ retried: 2 });
    let jobs = await outbox(h);
    expect(jobs.map((j) => [j.status, j.attempts, j.nextAttemptAt.getTime() - base.getTime()])).toEqual([
      ['queued', 1, 1000],
      ['queued', 1, 1000],
    ]);
    expect(await deliverDue(h, t, { ...cfg, now: () => new Date(base.getTime() + 500) })).toMatchObject({ retried: 0, sent: 0 });
    expect(await deliverDue(h, t, { ...cfg, now: () => new Date(base.getTime() + 1000) })).toMatchObject({ retried: 2 });
    jobs = await outbox(h);
    expect(jobs.map((j) => j.nextAttemptAt.getTime() - base.getTime())).toEqual([3000, 3000]);
    expect(await deliverDue(h, t, { ...cfg, now: () => new Date(base.getTime() + 3000) })).toMatchObject({ sent: 2 });
    jobs = await outbox(h);
    expect(jobs.map((j) => [j.status, j.attempts, j.lastError])).toEqual([
      ['sent', 3, null],
      ['sent', 3, null],
    ]);
    expect(retryDelayMs(20, 30_000, 3_600_000, () => 1)).toBe(3_600_000);
  });

  it('drops a job after 8 failed attempts and raises an alert; permanent errors drop at once', async () => {
    const { h, at } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    const jobs = await outbox(h);
    // Keep one job only.
    await withTx(h, (tx) => tx.delete(tables.notificationOutbox).where(eq(tables.notificationOutbox.id, jobs[1].id)));
    for (const j of jobs.slice(2)) await withTx(h, (tx) => tx.delete(tables.notificationOutbox).where(eq(tables.notificationOutbox.id, j.id)));

    const t = new MockTransport();
    t.queue(...Array.from({ length: 8 }, () => new Error('provider 502')));
    const alerts: string[] = [];
    let now = at(4, 60).getTime();
    for (let i = 0; i < 8; i++) {
      await deliverDue(h, t, { key: KEY, baseDelayMs: 1000, maxDelayMs: 1000, rand: () => 1, now: () => new Date(now), alert: (m) => alerts.push(m) });
      now += 1000;
    }
    const [job] = await outbox(h);
    expect(job).toMatchObject({ status: 'dropped', attempts: 8, lastError: 'provider 502' });
    expect(alerts).toHaveLength(1);
    expect(await deliverDue(h, t, { key: KEY, now: () => new Date(now + 10_000) })).toEqual({ sent: 0, retried: 0, dropped: 0, skipped: 0 });

    const { h: h2, at: at2 } = await setup();
    await planNotifications(h2, { now: PLAN_NOW, chainId: CHAIN });
    const t2 = new MockTransport();
    t2.queue(new TransportError('bot blocked by user', true));
    expect(await deliverDue(h2, t2, { key: KEY, batch: 1, now: () => at2(4, 60), alert: () => {} })).toMatchObject({ dropped: 1 });
  });

  it('skips jobs whose request is no longer actionable, and delivers ready requests as ready', async () => {
    const { h, chain, ix, at } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    // A1 cancelled by the cancel-only address; B1 executed; A2 closed by Spill.
    chain.mine([ev.cancel(VAULT_A, 1n, CANCEL_ONLY, VIA.cancel_addr), ev.execute(VAULT_B, 1n, DEST_2, ONE_ETH), ev.spilled(VAULT_A, 1n)]);
    await ix.runUntilIdle();
    const t = new MockTransport();
    expect(await deliverDue(h, t, { key: KEY, now: () => at(7, 60) })).toMatchObject({ sent: 0, skipped: 5 });
    const reasons = (await outbox(h)).map((j) => `${j.vault === VAULT_A ? 'A' : 'B'}${j.requestId}:${j.skipReason}`).sort();
    expect(reasons).toEqual(['A1:request_cancelled', 'A1:request_cancelled', 'A2:request_spilled', 'A2:request_spilled', 'B1:request_executed']);

    const s2 = await setup();
    await planNotifications(s2.h, { now: PLAN_NOW, chainId: CHAIN });
    const t2 = new MockTransport();
    // Two days later the Drip has ended but nothing closed the requests: still worth telling (Spill is possible).
    expect(await deliverDue(s2.h, t2, { key: KEY, now: () => s2.at(4, 2 * 86_400) })).toMatchObject({ sent: 5 });
    expect(t2.sent.every((s) => s.requestStatus === 'ready')).toBe(true);
  });

  it('skips jobs whose event was reorged out, and re-queues them if the event returns', async () => {
    const { h, chain, ix, subs, at } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    // Reorg removes blocks 3..6 (request A2 and B1), then the same request A2 transaction returns in a later block.
    const a2 = (await withTx(h, (tx) => tx.select().from(tables.vaultEvent).where(eq(tables.vaultEvent.blockNumber, 3))))[0];
    chain.rollback(4);
    chain.mine([], 'fork');
    chain.mine([{ ...ev.request(VAULT_A, 2n, ETH, DEST_1, 50n * ONE_ETH, BigInt(chain.timeOf(3)) + DAY), tx: a2.txHash as `0x${string}` }], 'fork');
    chain.mineEmpty(3, 'fork');
    // Before the indexer catches up with the replacement block, delivery sees removed events.
    await ix.runOnce(); // reorg handling only
    const t = new MockTransport();
    const r1 = await deliverDue(h, t, { key: KEY, now: () => at(4, 60) });
    expect(r1).toMatchObject({ sent: 2, skipped: 3 });
    expect((await outbox(h)).filter((j) => j.skipReason === 'event_removed')).toHaveLength(3);

    await ix.runUntilIdle();
    expect(await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN })).toMatchObject({ events: 1, jobs: 2 });
    const r2 = await deliverDue(h, t, { key: KEY, now: () => at(6, 60) });
    expect(r2).toMatchObject({ sent: 2 });
    expect(t.sent.filter((s) => s.payload.requestId === '2' && s.target === subs.all.target)).toHaveLength(1);
    expect((await outbox(h)).filter((j) => j.vault === VAULT_B).map((j) => j.skipReason)).toEqual(['event_removed']);
  });

  it('stops queued jobs on unsubscribe', async () => {
    const { h, subs, at } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    expect(await unsubscribe(h, { id: subs.all.id, managementToken: subs.all.managementToken })).toBe(true);
    const t = new MockTransport();
    expect(await deliverDue(h, t, { key: KEY, now: () => at(4, 60) })).toMatchObject({ sent: 3 });
    expect((await outbox(h)).filter((j) => j.subscriptionId === subs.all.id).map((j) => j.skipReason)).toEqual(['unsubscribed', 'unsubscribed']);
    expect(t.sent.some((s) => s.target === subs.all.target)).toBe(false);
  });

  it('reclaims jobs from a crashed worker after the lease, never while the lease holds', async () => {
    const { h, at } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    const now = at(4, 60);
    await withTx(h, (tx) => tx.update(tables.notificationOutbox).set({ status: 'sending', attempts: 1, lockedUntil: new Date(now.getTime() + 30_000) }));
    const t = new MockTransport();
    expect(await deliverDue(h, t, { key: KEY, now: () => now })).toMatchObject({ sent: 0 });
    expect(await deliverDue(h, t, { key: KEY, now: () => new Date(now.getTime() + 31_000) })).toMatchObject({ sent: 5 });
    expect((await outbox(h)).every((j) => j.attempts === 2 && j.status === 'sent')).toBe(true);
  });

  it('parallel workers never send the same job twice', async () => {
    const { h, at } = await setup();
    await planNotifications(h, { now: PLAN_NOW, chainId: CHAIN });
    const t = new MockTransport();
    const results = await Promise.all([1, 2, 3].map(() => deliverDue(h, t, { key: KEY, batch: 2, now: () => at(4, 60) })));
    const total = results.reduce((n, r) => n + r.sent, 0);
    const again = await deliverDue(h, t, { key: KEY, now: () => at(4, 60) });
    expect(total + again.sent).toBe(5);
    expect(new Set(t.sent.map((s) => s.idempotencyKey)).size).toBe(t.sent.length);
  });
});
