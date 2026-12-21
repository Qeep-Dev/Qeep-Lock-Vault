import { describe, expect, it } from 'vitest';
import { TelegramTransport, TransportError, isBotToken, type OutgoingNotification } from '../src/index';

const TOKEN = '123456789:AAFakeTokenForTests_abcdefghijklmnopq';
const note = (over: Partial<OutgoingNotification> = {}): OutgoingNotification => ({
  channel: 'telegram',
  target: '-1001234567890',
  idempotencyKey: 'k1',
  requestStatus: 'pending',
  payload: {
    chainId: 46630,
    vault: '0x345839f49550c307612684d81816c9773052e3c0',
    requestId: '1',
    asset: '0x0000000000000000000000000000000000000000',
    amount: '50000000000000',
    to: '0x0ed9587b64265a751656bea4bc115be747fdc721',
    executeAfter: '2026-12-17T11:06:10.000Z',
    blockNumber: 1,
    txHash: '0x' + 'ab'.repeat(32),
    link: 'https://qeep-lock-vault.vercel.app/app/vault/46630/0x345839f49550c307612684d81816c9773052e3c0',
    matchedRules: [],
  },
  ...over,
});

function stub(status: number, body: unknown = { ok: status === 200 }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, fetch };
}

async function failure(t: TelegramTransport, n = note()) {
  try {
    await t.send(n);
  } catch (e) {
    return e as TransportError;
  }
  throw new Error('expected a failure');
}

describe('TelegramTransport', () => {
  it('rejects a malformed token at construction', () => {
    expect(isBotToken(TOKEN)).toBe(true);
    expect(() => new TelegramTransport({ token: 'nope' })).toThrow(/invalid format/);
  });

  it('posts sendMessage to the chat with the formatted text and no link preview', async () => {
    const s = stub(200);
    await new TelegramTransport({ token: TOKEN, fetch: s.fetch }).send(note());
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    const body = JSON.parse(String(s.calls[0].init.body));
    expect(body.chat_id).toBe('-1001234567890');
    expect(body.text).toContain('Withdrawal requested');
    expect(body.text).toContain('request #1');
    expect(body.link_preview_options).toEqual({ is_disabled: true });
  });

  it('classifies 403 and 400 as permanent, 429 and 5xx as retryable, and never leaks the token', async () => {
    for (const [status, permanent] of [
      [403, true],
      [400, true],
      [429, false],
      [502, false],
    ] as const) {
      const s = stub(status, { ok: false, description: 'Forbidden: bot was blocked by the user' });
      const e = await failure(new TelegramTransport({ token: TOKEN, fetch: s.fetch }));
      expect(e).toBeInstanceOf(TransportError);
      expect(e.permanent).toBe(permanent);
      expect(e.message).toContain(String(status));
      expect(e.message).not.toContain(TOKEN);
      expect(e.message).not.toContain('1001234567890');
    }
  });

  it('treats network failures as retryable without echoing the URL', async () => {
    const fetch = async () => {
      throw new TypeError(`fetch failed for https://api.telegram.org/bot${TOKEN}/sendMessage`);
    };
    const e = await failure(new TelegramTransport({ token: TOKEN, fetch }));
    expect(e.permanent).toBe(false);
    expect(e.message).toBe('Telegram request network error.');
  });

  it('refuses other channels and malformed chat ids permanently without calling the API', async () => {
    const s = stub(200);
    const t = new TelegramTransport({ token: TOKEN, fetch: s.fetch });
    expect((await failure(t, note({ channel: 'test' }))).permanent).toBe(true);
    expect((await failure(t, note({ target: '@someone' }))).permanent).toBe(true);
    expect(s.calls).toHaveLength(0);
  });
});
