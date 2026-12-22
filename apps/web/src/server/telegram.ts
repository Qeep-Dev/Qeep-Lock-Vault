/*
 * Telegram webhook (DR-26, DR-44): completes the notification opt-in started by POST /api/v1/subscriptions.
 *
 * - Telegram proves the request came from it with the secret token registered through setWebhook; the
 *   handler compares the X-Telegram-Bot-Api-Secret-Token header in constant time and answers 401 otherwise.
 * - The only accepted command is `/start <token>` (private chat, from a `?start=` link) or
 *   `/start@<bot> <token>` (group, from a `?startgroup=` link). The chat id becomes the delivery target,
 *   stored encrypted by verifySubscription. Nothing else from the update is stored or logged.
 * - Link payloads carry a one-letter chat type prefix (START_PREFIX) in front of the one-time token. A payload
 *   sent from the other chat type gets a hint and does not use up the token. Telegram Desktop can auto-send a
 *   startgroup payload in the private chat with the bot before the user picks the group. Unprefixed tokens
 *   (links created before the prefix) are accepted from either chat type.
 * - The handler answers 200 for every authentic update it has finished with, so Telegram does not resend it.
 *   It answers 503 when the database is unreachable, so Telegram retries later.
 */
import { timingSafeEqual } from 'node:crypto';
import { parseTargetKey, verifySubscription, type TargetKey } from '@qeep/db';
import { apiError, json, unavailable, type Deps } from './api';

export interface TelegramEnv {
  token: string;
  secret: string;
  key: TargetKey;
}

/** Returns null unless the bot token, webhook secret, and target key are all configured and well formed. */
export function readTelegramEnv(env: Record<string, string | undefined> = process.env): TelegramEnv | null {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const secret = (env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  let key: TargetKey | null = null;
  try {
    key = parseTargetKey(env.SUBSCRIPTION_ENCRYPTION_KEY);
  } catch {
    console.error('[telegram] SUBSCRIPTION_ENCRYPTION_KEY must be 32 bytes, base64 encoded.');
  }
  if (!/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) return null;
  // Telegram allows 1-256 characters of A-Z, a-z, 0-9, _ and -; QEEP requires at least 32.
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(secret)) return null;
  if (!key) return null;
  return { token, secret, key };
}

export const REPLIES = {
  verified: 'QEEP notifications are on for this chat. You will get a message when a withdrawal is requested from the vault.',
  expired: 'This link has expired. Create a new notification link in the QEEP app.',
  invalid: 'This link is not valid or was already used. Create a new notification link in the QEEP app.',
  noToken: 'Open the notification link from the QEEP app to turn on notifications.',
  groupLinkInPrivate: 'This link turns on QEEP notifications for a group. Pick the group in Telegram to finish.',
  privateLinkInGroup: 'This link is for a private chat with the bot. To use a group, choose "Add to a Telegram group" in the QEEP app.',
} as const;

/** Chat type marker in front of the start token in the app's links. Tokens are 43 base64url characters. */
export const START_PREFIX = { private: 'p', group: 'g' } as const;
const TOKEN_LENGTH = 43;

export type ChatKind = 'private' | 'group';
export type StartCommand = { chatId: string; chat: ChatKind; token: string | null; tokenFor: ChatKind | null };

/** Splits a link payload into the token and the chat type it was issued for (null: either type). */
export function splitStartPayload(payload: string): { token: string; tokenFor: ChatKind | null } {
  if (payload.length === TOKEN_LENGTH + 1) {
    if (payload[0] === START_PREFIX.private) return { token: payload.slice(1), tokenFor: 'private' };
    if (payload[0] === START_PREFIX.group) return { token: payload.slice(1), tokenFor: 'group' };
  }
  return { token: payload, tokenFor: null };
}

interface TelegramUpdate {
  message?: { text?: unknown; chat?: { id?: unknown; type?: unknown } };
}

/**
 * Extracts `/start <token>` from a message update. Returns null for anything that is not a /start command
 * addressed to this bot, or that comes from a channel.
 */
export function parseStart(update: unknown, botUsername: string | null): StartCommand | null {
  const msg = (update as TelegramUpdate | null)?.message;
  if (!msg || typeof msg.text !== 'string' || !msg.chat) return null;
  const { id, type } = msg.chat;
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) return null;
  if (type !== 'private' && type !== 'group' && type !== 'supergroup') return null;
  const m = /^\/start(?:@([A-Za-z0-9_]{5,32}))?(?:\s+(\S+))?\s*$/.exec(msg.text.trim());
  if (!m) return null;
  if (m[1] && (!botUsername || m[1].toLowerCase() !== botUsername.toLowerCase())) return null;
  // In a group, a bare /start may be meant for another bot; only answer commands addressed to this one.
  if (type !== 'private' && !m[1]) return null;
  const chat: ChatKind = type === 'private' ? 'private' : 'group';
  if (!m[2] || !/^[A-Za-z0-9_-]{20,64}$/.test(m[2])) return { chatId: String(id), chat, token: null, tokenFor: null };
  return { chatId: String(id), chat, ...splitStartPayload(m[2]) };
}

function secretMatches(header: string | null, secret: string) {
  if (!header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

async function reply(tg: TelegramEnv, chatId: string, text: string, fetchImpl: FetchLike) {
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${tg.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) console.error(`[telegram] reply failed with HTTP ${res.status}`);
  } catch {
    // The opt-in itself succeeded or failed already; a lost reply only costs the confirmation text.
    console.error('[telegram] reply failed: network error');
  }
}

const MAX_UPDATE = 64 * 1024;

export interface TelegramDeps extends Deps {
  telegram: TelegramEnv | null;
  fetch?: FetchLike;
}

export async function handleTelegramWebhook(req: Request, _p: Record<string, string | undefined>, deps: TelegramDeps): Promise<Response> {
  const tg = deps.telegram;
  if (!tg) return apiError(503, 'notifications_unavailable', 'Notifications are not configured on this deployment.');
  if (!secretMatches(req.headers.get('x-telegram-bot-api-secret-token'), tg.secret))
    return apiError(401, 'unauthorized', 'Unknown webhook sender.');
  const text = await req.text();
  if (text.length > MAX_UPDATE) return json({ ok: true });
  let update: unknown;
  try {
    update = JSON.parse(text);
  } catch {
    return json({ ok: true });
  }
  const cmd = parseStart(update, deps.env.telegramBot);
  if (!cmd) return json({ ok: true });
  const send = deps.fetch ?? ((u: string, i: RequestInit) => fetch(u, i));
  if (!cmd.token) {
    await reply(tg, cmd.chatId, REPLIES.noToken, send);
    return json({ ok: true });
  }
  if (cmd.tokenFor && cmd.tokenFor !== cmd.chat) {
    // Leave the token unused so the right chat can still complete the opt-in.
    await reply(tg, cmd.chatId, cmd.chat === 'private' ? REPLIES.groupLinkInPrivate : REPLIES.privateLinkInGroup, send);
    return json({ ok: true });
  }
  if (!deps.db) return unavailable();
  let result: Awaited<ReturnType<typeof verifySubscription>>;
  try {
    result = await verifySubscription(deps.db, tg.key, { startToken: cmd.token, target: cmd.chatId, now: deps.now });
  } catch (err) {
    console.error(`[telegram] verify failed: ${err instanceof Error ? err.message.slice(0, 200) : 'unknown error'}`);
    return unavailable();
  }
  await reply(tg, cmd.chatId, result.ok ? REPLIES.verified : REPLIES[result.reason], send);
  return json({ ok: true });
}
