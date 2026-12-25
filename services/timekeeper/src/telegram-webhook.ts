/*
 * Registers the Telegram webhook (DR-44). Run on the operator's machine; reads TELEGRAM_BOT_TOKEN and
 * TELEGRAM_WEBHOOK_SECRET from services/.env.local (or the file named by QEEP_ENV_FILE) and prints nothing secret.
 * `set` needs the bot's username, so the webhook of another environment's bot is never replaced by mistake.
 *   pnpm --filter @qeep/timekeeper exec tsx src/telegram-webhook.ts set https://<web origin> <bot username>
 *   pnpm --filter @qeep/timekeeper exec tsx src/telegram-webhook.ts info
 *   pnpm --filter @qeep/timekeeper exec tsx src/telegram-webhook.ts delete
 */
import { loadServiceEnv } from '@qeep/db';
import { TELEGRAM_API, isBotToken } from './telegram';

loadServiceEnv('TELEGRAM_BOT_TOKEN');

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const token = process.env.TELEGRAM_BOT_TOKEN || fail('TELEGRAM_BOT_TOKEN is not set (services/.env.local).');
if (!isBotToken(token)) fail('TELEGRAM_BOT_TOKEN has an invalid format.');

async function call(method: string, body: Record<string, unknown> = {}) {
  const res = await fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => fail(`${method}: network error`));
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!json.ok) fail(`${method} failed: HTTP ${res.status} ${json.description ?? ''}`.trim());
  return json.result;
}

const [cmd, origin, botName] = process.argv.slice(2);
if (cmd === 'set') {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || fail('TELEGRAM_WEBHOOK_SECRET is not set (services/.env.local).');
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(secret)) fail('TELEGRAM_WEBHOOK_SECRET must be 32-256 characters of A-Z, a-z, 0-9, _ or -.');
  let url: URL;
  try {
    url = new URL('/api/v1/telegram/webhook', origin);
  } catch {
    fail('Usage: telegram-webhook.ts set https://<web origin> <bot username>');
  }
  if (url.protocol !== 'https:') fail('Telegram only delivers webhooks to https URLs.');
  const bot = ((await call('getMe')) as { username?: string }).username ?? '';
  if ((botName ?? '').replace(/^@/, '').toLowerCase() !== bot.toLowerCase()) fail(`This token belongs to @${bot}. Repeat its username as the last argument to continue.`);
  await call('setWebhook', { url: url.href, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true });
  console.log(`Webhook of @${bot} set to ${url.href}`);
} else if (cmd === 'info') {
  const r = (await call('getWebhookInfo')) as Record<string, unknown>;
  const me = (await call('getMe')) as { username?: string };
  console.log(
    JSON.stringify(
      {
        bot: me.username,
        url: r.url,
        pendingUpdates: r.pending_update_count,
        lastErrorDate: r.last_error_date ? new Date(Number(r.last_error_date) * 1000).toISOString() : null,
        lastErrorMessage: r.last_error_message ?? null,
        allowedUpdates: r.allowed_updates ?? null,
      },
      null,
      2,
    ),
  );
} else if (cmd === 'delete') {
  await call('deleteWebhook', { drop_pending_updates: true });
  console.log('Webhook deleted.');
} else {
  fail('Usage: telegram-webhook.ts set https://<web origin> <bot username> | info | delete');
}
