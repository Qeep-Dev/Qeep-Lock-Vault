/*
 * CLI: pnpm timekeeper:run [-- --once]
 * Plans notification jobs and flag intents from indexed events, then delivers due jobs through the
 * log transport (DR-44 pending: no Telegram bot is provisioned). Reads services/.env.local.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { connectPg, isAddress, loadTargetKey, parseRules, schemaName, type Hex } from '@qeep/db';
import { deliverDue } from './deliver';
import { planNotifications } from './plan';
import { LogTransport } from './transport';

const envFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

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
const transport = new LogTransport();

try {
  do {
    const p = await planNotifications(h, { chainId, botAddress: bot as Hex | null, flagRules, linkOrigin: process.env.NOTIFY_LINK_ORIGIN || null });
    const d = await deliverDue(h, transport, { key });
    console.log(`[timekeeper] planned ${p.jobs} jobs and ${p.intents} flag intents from ${p.events} events; delivery ${JSON.stringify(d)}`);
    if (!once) await new Promise((r) => setTimeout(r, Number(process.env.TIMEKEEPER_POLL_MS || 5000)));
  } while (!once);
} finally {
  await h.close();
}
