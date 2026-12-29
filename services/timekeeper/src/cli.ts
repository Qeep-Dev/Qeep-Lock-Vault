/*
 * CLI: pnpm timekeeper:run [-- --once]
 * Plans notification jobs and flag intents from indexed events, then delivers due jobs.
 * Transport: TIMEKEEPER_TRANSPORT=telegram|log. The default is telegram when TELEGRAM_BOT_TOKEN is set,
 * otherwise log. The log transport marks jobs as sent, so never run it against a shared schema that has
 * real subscribers. Reads services/.env.local (or the file named by QEEP_ENV_FILE) when DATABASE_URL is not already
 * set. On mainnet the transport must be chosen, and links need the https origin of the mainnet app.
 */
import { assertChainIsolated, connectPg, expireStartTokens, isAddress, loadServiceEnv, loadTargetKey, MAINNET_CHAIN_ID, parseRules, schemaName, type Hex } from '@qeep/db';
import { deliverDue } from './deliver';
import { runWorker } from './loop';
import { planNotifications } from './plan';
import { TelegramTransport } from './telegram';
import { LogTransport, type Transport } from './transport';

loadServiceEnv();

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const url = process.env.DATABASE_URL || fail('DATABASE_URL is not set (services/.env.local).');
const chainId = Number(process.env.TIMEKEEPER_CHAIN_ID || process.env.INDEXER_CHAIN_ID || fail('TIMEKEEPER_CHAIN_ID is not set.'));
const key = loadTargetKey() ?? fail('SUBSCRIPTION_ENCRYPTION_KEY is not set (32 bytes, base64).');
const bot = process.env.TIMEKEEPER_BOT_ADDRESS || null;
if (bot && !isAddress(bot)) fail('TIMEKEEPER_BOT_ADDRESS must be an address.');
let flagRules = null;
if (process.env.TIMEKEEPER_FLAG_RULES) {
  const parsed = parseRules(JSON.parse(process.env.TIMEKEEPER_FLAG_RULES), { allowAll: false });
  if (!parsed.ok) fail(`TIMEKEEPER_FLAG_RULES: ${parsed.error}`);
  flagRules = parsed.rules;
}
const once = process.argv.includes('--once');
const h = connectPg(url, schemaName());
const mode = process.env.TIMEKEEPER_TRANSPORT || (process.env.TELEGRAM_BOT_TOKEN ? 'telegram' : 'log');
const linkOrigin = process.env.NOTIFY_LINK_ORIGIN || null;
if (chainId === MAINNET_CHAIN_ID) {
  if (!process.env.TIMEKEEPER_TRANSPORT) fail('TIMEKEEPER_TRANSPORT must be set for mainnet (telegram).');
  if (!linkOrigin?.startsWith('https://') || /testnet/i.test(linkOrigin)) fail('NOTIFY_LINK_ORIGIN must be the https origin of the mainnet app.');
}
let transport: Transport;
if (mode === 'telegram') {
  const token = process.env.TELEGRAM_BOT_TOKEN || fail('TIMEKEEPER_TRANSPORT=telegram needs TELEGRAM_BOT_TOKEN.');
  try {
    transport = new TelegramTransport({ token, timeZone: process.env.NOTIFY_TIMEZONE || 'UTC' });
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
} else if (mode === 'log') {
  transport = new LogTransport();
} else {
  fail('TIMEKEEPER_TRANSPORT must be "telegram" or "log".');
}
console.log(`[timekeeper] chain ${chainId}, transport ${mode}`);
let stop = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => (stop = true));

try {
  await assertChainIsolated(h, chainId);
  const round = async () => {
    const p = await planNotifications(h, { chainId, botAddress: bot as Hex | null, flagRules, linkOrigin });
    const d = await deliverDue(h, transport, { key });
    const expired = await expireStartTokens(h);
    if (once || p.events || p.jobs || p.intents || d.sent || d.retried || d.dropped || d.skipped || expired)
      console.log(
        `[timekeeper] planned ${p.jobs} jobs and ${p.intents} flag intents from ${p.events} events; delivery ${JSON.stringify(d)}; expired opt-ins ${expired}`,
      );
  };
  if (once) await round();
  else await runWorker(round, { pollMs: Number(process.env.TIMEKEEPER_POLL_MS || 5000), stopped: () => stop });
} finally {
  await h.close();
}
