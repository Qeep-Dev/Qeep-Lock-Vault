import { createSubscription, decryptTarget, tables, withTx, type DbHandle } from '@qeep/db';
import { createTestDb } from '@qeep/db/testing';
import { VAULT_A } from '@qeep/indexer/fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readEnv } from './api';
import { REPLIES, START_PREFIX, handleTelegramWebhook, parseStart, readTelegramEnv, type TelegramDeps } from './telegram';

const KEY_B64 = Buffer.alloc(32, 7).toString('base64');
const TOKEN = '123456789:AAFakeTokenForTests_abcdefghijklmnopq';
const SECRET = 's'.repeat(40);
const tg = readTelegramEnv({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET, SUBSCRIPTION_ENCRYPTION_KEY: KEY_B64 })!;
const env = readEnv({ TELEGRAM_BOT_USERNAME: 'qeep_test_bot' });
let h: DbHandle;

beforeAll(async () => {
  h = await createTestDb();
});
afterAll(async () => {
  await h?.close();
});

function harness(over: Partial<TelegramDeps> = {}) {
  const replies: { chat_id: string; text: string }[] = [];
  const fetch = async (_url: string, init: RequestInit) => {
    replies.push(JSON.parse(String(init.body)));
    return new Response('{"ok":true}', { status: 200 });
  };
  const deps: TelegramDeps = { db: h, now: new Date(), env, telegram: tg, fetch, ...over };
  return { deps, replies };
}

const update = (text: string, chat: { id: number; type: string } = { id: 555001, type: 'private' }) => ({ update_id: 1, message: { message_id: 1, text, chat } });
const post = (body: unknown, secret: string | null = SECRET) =>
  new Request('http://localhost/api/v1/telegram/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(secret ? { 'x-telegram-bot-api-secret-token': secret } : {}) },
    body: JSON.stringify(body),
  });

async function newSub() {
  return createSubscription(h, { chainId: 46630, vault: VAULT_A, channel: 'telegram', rules: { all: true } });
}
async function stored(id: string) {
  const all = await withTx(h, (tx) => tx.select().from(tables.notificationSubscription));
  return all.find((r) => r.id === id)!;
}

describe('readTelegramEnv', () => {
  it('needs a well-formed token, a long secret, and a 32-byte key', () => {
    expect(tg).not.toBeNull();
    expect(readTelegramEnv({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: 'short', SUBSCRIPTION_ENCRYPTION_KEY: KEY_B64 })).toBeNull();
    expect(readTelegramEnv({ TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_WEBHOOK_SECRET: SECRET, SUBSCRIPTION_ENCRYPTION_KEY: KEY_B64 })).toBeNull();
    expect(readTelegramEnv({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET, SUBSCRIPTION_ENCRYPTION_KEY: 'AAAA' })).toBeNull();
  });
});

describe('parseStart', () => {
  it('accepts /start in private chats and /start@bot in groups only', () => {
    const t = 'A'.repeat(43);
    expect(parseStart(update(`/start ${t}`), 'qeep_test_bot')).toEqual({ chatId: '555001', chat: 'private', token: t, tokenFor: null });
    expect(parseStart(update(`/start@QEEP_test_bot ${t}`, { id: -1009, type: 'supergroup' }), 'qeep_test_bot')).toEqual({ chatId: '-1009', chat: 'group', token: t, tokenFor: null });
    expect(parseStart(update(`/start ${t}`, { id: -1009, type: 'group' }), 'qeep_test_bot')).toBeNull();
    expect(parseStart(update(`/start@other_bot ${t}`, { id: -1009, type: 'group' }), 'qeep_test_bot')).toBeNull();
    expect(parseStart(update(`/start ${t}`, { id: -1009, type: 'channel' }), 'qeep_test_bot')).toBeNull();
    expect(parseStart(update('hello'), 'qeep_test_bot')).toBeNull();
    expect(parseStart(update('/start'), 'qeep_test_bot')).toEqual({ chatId: '555001', chat: 'private', token: null, tokenFor: null });
    expect(parseStart(update('/start bad!token'), 'qeep_test_bot')).toEqual({ chatId: '555001', chat: 'private', token: null, tokenFor: null });
    expect(parseStart({ nope: 1 }, 'qeep_test_bot')).toBeNull();
    // App links mark the chat type in front of the 43-character token.
    const tok = 'A'.repeat(43);
    expect(parseStart(update(`/start p${tok}`), 'qeep_test_bot')).toEqual({ chatId: '555001', chat: 'private', token: tok, tokenFor: 'private' });
    expect(parseStart(update(`/start@qeep_test_bot g${tok}`, { id: -1009, type: 'group' }), 'qeep_test_bot')).toEqual({
      chatId: '-1009',
      chat: 'group',
      token: tok,
      tokenFor: 'group',
    });
    expect(parseStart(update(`/start ${'g'.repeat(43)}`), 'qeep_test_bot')).toEqual({ chatId: '555001', chat: 'private', token: 'g'.repeat(43), tokenFor: null });
  });
});

describe('POST /api/v1/telegram/webhook', () => {
  it('answers 503 when Telegram is not configured and 401 without the right secret', async () => {
    expect((await handleTelegramWebhook(post(update('/start')), {}, harness({ telegram: null }).deps)).status).toBe(503);
    expect((await handleTelegramWebhook(post(update('/start'), null), {}, harness().deps)).status).toBe(401);
    expect((await handleTelegramWebhook(post(update('/start'), 'x'.repeat(40)), {}, harness().deps)).status).toBe(401);
  });

  it('verifies a private opt-in, stores the chat id encrypted, and confirms once', async () => {
    const sub = await newSub();
    const { deps, replies } = harness();
    const res = await handleTelegramWebhook(post(update(`/start ${sub.startToken}`)), {}, deps);
    expect(res.status).toBe(200);
    expect(replies).toEqual([{ chat_id: '555001', text: REPLIES.verified }]);
    const row = await stored(sub.id);
    expect(row.verifiedAt).not.toBeNull();
    expect(row.startTokenHash).toBeNull();
    expect(row.targetCiphertext).not.toContain('555001');
    expect(decryptTarget(tg.key, row.targetCiphertext!, sub.id)).toBe('555001');

    // Telegram resends or someone replays the link: the token is spent.
    const again = harness();
    await handleTelegramWebhook(post(update(`/start ${sub.startToken}`, { id: 777, type: 'private' })), {}, again.deps);
    expect(again.replies).toEqual([{ chat_id: '777', text: REPLIES.invalid }]);
    expect(decryptTarget(tg.key, (await stored(sub.id)).targetCiphertext!, sub.id)).toBe('555001');
  });

  it('verifies a group opt-in from /start@bot', async () => {
    const sub = await newSub();
    const { deps, replies } = harness();
    await handleTelegramWebhook(post(update(`/start@qeep_test_bot ${sub.startToken}`, { id: -1002233, type: 'supergroup' })), {}, deps);
    expect(replies[0]).toEqual({ chat_id: '-1002233', text: REPLIES.verified });
    expect(decryptTarget(tg.key, (await stored(sub.id)).targetCiphertext!, sub.id)).toBe('-1002233');
  });

  it('keeps a group link unused when it arrives in the private chat first, then verifies the group', async () => {
    const sub = await newSub();
    const groupPayload = `${START_PREFIX.group}${sub.startToken}`;
    const priv = harness();
    await handleTelegramWebhook(post(update(`/start ${groupPayload}`)), {}, priv.deps);
    expect(priv.replies).toEqual([{ chat_id: '555001', text: REPLIES.groupLinkInPrivate }]);
    expect((await stored(sub.id)).verifiedAt).toBeNull();

    const group = harness();
    await handleTelegramWebhook(post(update(`/start@qeep_test_bot ${groupPayload}`, { id: -1004455, type: 'supergroup' })), {}, group.deps);
    expect(group.replies).toEqual([{ chat_id: '-1004455', text: REPLIES.verified }]);
    expect(decryptTarget(tg.key, (await stored(sub.id)).targetCiphertext!, sub.id)).toBe('-1004455');
  });

  it('keeps a private link unused when it is sent in a group', async () => {
    const sub = await newSub();
    const privatePayload = `${START_PREFIX.private}${sub.startToken}`;
    const group = harness();
    await handleTelegramWebhook(post(update(`/start@qeep_test_bot ${privatePayload}`, { id: -1004455, type: 'group' })), {}, group.deps);
    expect(group.replies).toEqual([{ chat_id: '-1004455', text: REPLIES.privateLinkInGroup }]);
    expect((await stored(sub.id)).verifiedAt).toBeNull();

    const priv = harness();
    await handleTelegramWebhook(post(update(`/start ${privatePayload}`)), {}, priv.deps);
    expect(priv.replies).toEqual([{ chat_id: '555001', text: REPLIES.verified }]);
  });

  it('reports an expired link and leaves the subscription unverified', async () => {
    const sub = await newSub();
    const { deps, replies } = harness({ now: new Date(Date.now() + 31 * 60 * 1000) });
    await handleTelegramWebhook(post(update(`/start ${sub.startToken}`)), {}, deps);
    expect(replies[0].text).toBe(REPLIES.expired);
    expect((await stored(sub.id)).verifiedAt).toBeNull();
  });

  it('ignores unrelated updates and answers a bare /start with guidance', async () => {
    const quiet = harness();
    expect((await handleTelegramWebhook(post({ update_id: 2, edited_message: {} }), {}, quiet.deps)).status).toBe(200);
    expect(quiet.replies).toEqual([]);
    const bare = harness();
    await handleTelegramWebhook(post(update('/start')), {}, bare.deps);
    expect(bare.replies).toEqual([{ chat_id: '555001', text: REPLIES.noToken }]);
  });

  it('answers 503 so Telegram retries when the database is missing', async () => {
    const sub = await newSub();
    const res = await handleTelegramWebhook(post(update(`/start ${sub.startToken}`)), {}, harness({ db: null }).deps);
    expect(res.status).toBe(503);
  });
});
