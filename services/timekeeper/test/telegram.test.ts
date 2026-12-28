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

describe('notification formatting', () => {
  it('formats ETH amounts, times in the configured zone with UTC, and the time left', async () => {
    const { formatAmount, formatUnits, formatTime, formatIn, formatMessage } = await import('../src/index');
    expect(formatUnits('500000000000000', 18)).toBe('0.0005');
    expect(formatUnits('1234500000000000000000', 18)).toBe('1,234.5');
    expect(formatUnits('1', 18)).toBe('<0.000001');
    expect(formatUnits('0', 18)).toBe('0');
    expect(formatTime('2026-12-22T11:05:18.000Z', 'Europe/Berlin')).toBe('22 Dec 2026, 12:05 UTC+1 (11:05 UTC)');
    expect(formatTime('2026-12-22T23:05:18.000Z', 'Europe/Berlin')).toBe('23 Dec 2026, 00:05 UTC+1 (22 Dec 2026, 23:05 UTC)');
    expect(formatTime('2026-12-22T11:05:18.000Z')).toBe('22 Dec 2026, 11:05 UTC');
    expect(formatTime('2026-12-22T11:05:18.000Z', 'Not/AZone')).toBe('22 Dec 2026, 11:05 UTC');
    expect(formatIn('2026-12-22T11:05:18.000Z', new Date('2026-12-22T10:06:00.000Z'))).toBe('in 59 min');
    expect(formatIn('2026-12-22T11:05:18.000Z', new Date('2026-12-22T12:00:00.000Z'))).toBeNull();
    const text = formatMessage(note().payload, 'pending', { timeZone: 'Europe/Berlin' });
    expect(text).toContain('Amount: 0.00005 ETH');
    expect(text).toContain('Ready at: 17 Dec 2026, 12:06 UTC+1 (11:06 UTC)');
    expect(text).not.toContain('base units');
    // Mainnet tokens on the official list are named. The same address on another chain, or any other token, is not.
    const usdg = { asset: '0x5fc5360d0400a0fd4f2af552add042d716f1d168', amount: '2500000' };
    expect(formatAmount({ chainId: 4663, ...usdg })).toBe('2.5 USDG (0x5fc5…d168)');
    expect(formatAmount({ chainId: 46630, ...usdg })).toBe('2,500,000 base units of token 0x5fc5…d168');
  });

  it('sends HTML with escaped values and URL buttons only for public links', async () => {
    const s = stub(200);
    await new TelegramTransport({ token: TOKEN, fetch: s.fetch, timeZone: 'Europe/Berlin' }).send(note());
    const body = JSON.parse(String(s.calls[0].init.body));
    expect(body.parse_mode).toBe('HTML');
    expect(body.text).toContain('<b>Amount:</b> <b>0.00005 ETH</b>');
    expect(body.text).toContain('<code>0x0ed9587b64265a751656bea4bc115be747fdc721</code>');
    expect(body.reply_markup.inline_keyboard[0].map((b: { text: string }) => b.text)).toEqual(['Open in QEEP', 'View transaction']);

    const local = stub(200);
    const n = note();
    n.payload.link = 'http://localhost:3000/app/v/46630/0x1/withdrawals/1';
    n.payload.chainId = 31337;
    await new TelegramTransport({ token: TOKEN, fetch: local.fetch }).send(n);
    const b2 = JSON.parse(String(local.calls[0].init.body));
    expect(b2.reply_markup).toBeUndefined();
    expect(b2.text).toContain('http://localhost:3000/app/v/46630/0x1/withdrawals/1');
  });
});
