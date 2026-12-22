/*
 * Telegram transport (DR-26, DR-44). Sends the notification text with the Bot API `sendMessage`.
 * The bot token is part of the request URL, so it never appears in errors or logs: every error message
 * is built here from the HTTP status and Telegram's description only.
 * Error classes:
 *   permanent  400 (chat not found, bad chat id), 403 (bot blocked, kicked, or removed from the group)
 *   retryable  429 (rate limit), 5xx, network failures, timeouts
 */
import { TransportError, formatTelegram, type OutgoingNotification, type Transport } from './transport';

export const TELEGRAM_API = 'https://api.telegram.org';

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface TelegramOptions {
  token: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  apiBase?: string;
  /** IANA zone for times in messages (NOTIFY_TIMEZONE). UTC is always shown as well. */
  timeZone?: string;
}

/** Bot tokens look like `123456789:AA...`; anything else is a configuration error. */
export const isBotToken = (t: string) => /^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(t);

export class TelegramTransport implements Transport {
  private readonly fetch: FetchLike;
  private readonly timeoutMs: number;
  private readonly base: string;

  constructor(private readonly opts: TelegramOptions) {
    if (!isBotToken(opts.token)) throw new Error('TELEGRAM_BOT_TOKEN has an invalid format.');
    this.fetch = opts.fetch ?? ((u, i) => fetch(u, i));
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.base = opts.apiBase ?? TELEGRAM_API;
  }

  async send(n: OutgoingNotification): Promise<void> {
    if (n.channel !== 'telegram') throw new TransportError(`Unsupported channel ${n.channel}.`, true);
    if (!/^-?\d{1,20}$/.test(n.target)) throw new TransportError('Stored Telegram chat id is malformed.', true);
    let res: Response;
    try {
      res = await this.fetch(`${this.base}/bot${this.opts.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: n.target,
          ...formatTelegram(n.payload, n.requestStatus, { timeZone: this.opts.timeZone, now: new Date() }),
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const kind = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'network error';
      throw new TransportError(`Telegram request ${kind}.`);
    }
    if (res.ok) return;
    let description = '';
    try {
      const body = (await res.json()) as { description?: unknown };
      if (typeof body.description === 'string') description = body.description.slice(0, 120);
    } catch {
      // Body is not JSON; the status is enough.
    }
    const msg = `Telegram ${res.status}${description ? `: ${description}` : ''}`;
    throw new TransportError(msg, res.status === 400 || res.status === 403);
  }
}
