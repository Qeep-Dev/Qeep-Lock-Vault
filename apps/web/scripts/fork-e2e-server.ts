/*
 * Server for the full mainnet rehearsal (playwright.fork.config.ts). Everything listens on 127.0.0.1:
 *   1. contracts/script/fork-rehearsal.sh: anvil fork of 4663, Safe, factory with gate and cap, allowlist, go-live,
 *   2. a temporary PostgreSQL cluster, migrated into the schema `qeep_mainnet` with `pnpm db:migrate`,
 *   3. the indexer and the Timekeeper with the mainnet settings, and a stand-in for the Telegram Bot API,
 *   4. a production build of the app with NEXT_PUBLIC_QEEP_ENV=mainnet.
 * All keys, accounts, and tokens are throwaway values for this run. The only outside access is reading FORK_RPC_URL.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FORK_RPC_URL = process.env.FORK_RPC_URL;
if (!FORK_RPC_URL) throw new Error('Set FORK_RPC_URL to a mainnet RPC endpoint. It is only read.');
const ROOT = resolve('../..');
const [WEB_PORT, ANVIL_PORT, PG_PORT, TG_PORT] = [Number(process.env.LIVE_WEB_PORT || 3006), 8551, 5498, 8552];
const RPC = `http://127.0.0.1:${ANVIL_PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'qeep-fork-'));
const pgBin = ['/opt/homebrew/opt/postgresql@14/bin', '/usr/lib/postgresql/17/bin'].find((d) => existsSync(join(d, 'initdb')));
const PATH = [join(homedir(), '.foundry', 'bin'), pgBin, process.env.PATH].filter(Boolean).join(':');
const children: ChildProcess[] = [];

let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  try {
    execFileSync('pg_ctl', ['-D', join(dir, 'pg'), '-m', 'immediate', 'stop'], { stdio: 'ignore', env: { ...process.env, PATH } });
  } catch {
    // not started
  }
  await Promise.all(children.map((c) => c.exitCode !== null || c.signalCode !== null || new Promise((r) => (c.once('exit', r), setTimeout(r, 5000)))));
  rmSync(dir, { recursive: true, force: true });
  rmSync(join(ROOT, 'deployments', '4663.fork.json'), { force: true });
  process.exit(code);
}
process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));

function start(name: string, cmd: string, args: string[], env: Record<string, string>, cwd = ROOT) {
  const c = spawn(cmd, args, { cwd, env: { ...process.env, PATH, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [c.stdout, c.stderr])
    s.on('data', (d: Buffer) => {
      for (const l of d.toString().split('\n')) if (l.trim() && !l.includes('NPM_TOKEN')) console.log(`[${name}] ${l}`);
    });
  c.on('exit', (code) => {
    if (code === null || stopping) return;
    console.log(`[${name}] exited with ${code}`);
    if (code) void stop(1);
  });
  children.push(c);
}

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = (await r.json()) as { result: T; error?: { message: string } };
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

async function main() {
  // Fresh addresses without a history on the real chain. anvil signs for them, so no key exists.
  const account = () => '0x' + randomBytes(20).toString('hex');
  const accounts = { creator: account(), stranger: account(), backup: account(), dest: account(), holder: account() };
  const hold = join(dir, 'hold');
  mkdirSync(hold);

  // Next loads .env.local; every name it could hold is set here, so real values never reach this run.
  const web: Record<string, string> = {
    NEXT_DIST_DIR: '.next-live',
    NEXT_PUBLIC_QEEP_ENV: 'mainnet',
    NEXT_PUBLIC_CHAIN_ID: '4663',
    NEXT_PUBLIC_SITE_URL: 'https://qeep.invalid',
    NEXT_PUBLIC_ALLOW_INDEXING: 'false',
    NEXT_PUBLIC_SOCIAL_X: '',
    NEXT_PUBLIC_RPC_URL: RPC,
    NEXT_PUBLIC_EXPLORER_URL: '',
    NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: '',
  };
  const telegram = { TELEGRAM_BOT_USERNAME: 'qeep_rehearsal_bot', TELEGRAM_BOT_TOKEN: `10000:${randomBytes(24).toString('hex')}`, TELEGRAM_STUB_URL: `http://127.0.0.1:${TG_PORT}`, NODE_OPTIONS: `--import=${resolve('scripts/telegram-stub.mjs')}` };
  const secret = randomBytes(32).toString('hex');
  const db = {
    DATABASE_URL: `postgres://qeep@127.0.0.1:${PG_PORT}/qeep`,
    DATABASE_SSL_CA: '',
    DATABASE_SSL_CA_FILE: '',
    QEEP_DB_SCHEMA: 'qeep_mainnet',
    QEEP_ENV_FILE: '',
    SUBSCRIPTION_ENCRYPTION_KEY: createHash('sha256').update(randomBytes(32)).digest('base64'),
  };

  start('chain', 'bash', ['contracts/script/fork-rehearsal.sh', FORK_RPC_URL!], { REHEARSAL_HOLD: hold, REHEARSAL_PORT: String(ANVIL_PORT), REHEARSAL_CREATOR: accounts.creator });
  const quiet = { stdio: ['ignore', 'ignore', 'inherit'] as ['ignore', 'ignore', 'inherit'], cwd: ROOT, env: { ...process.env, PATH, ...db } };
  execFileSync('initdb', ['-D', join(dir, 'pg'), '-U', 'qeep', '--auth=trust', '-E', 'UTF8'], quiet);
  execFileSync('pg_ctl', ['-D', join(dir, 'pg'), '-o', `-p ${PG_PORT} -c listen_addresses=127.0.0.1 -k ${dir}`, '-l', join(dir, 'pg.log'), '-w', 'start'], quiet);
  execFileSync('createdb', ['-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'qeep', 'qeep'], quiet);
  execFileSync('pnpm', ['-s', 'db:migrate'], { ...quiet, env: { ...quiet.env, QEEP_DB_TARGET_CONFIRM: '127.0.0.1' } });

  // Telegram stand-in: keeps what the bot would have sent. GET returns the list.
  const sent: unknown[] = [];
  createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.method === 'POST') sent.push({ method: req.url!.split('/').pop(), at: Date.now(), ...JSON.parse(body || '{}') });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.method === 'POST' ? { ok: true, result: {} } : sent));
    });
  }).listen(TG_PORT, '127.0.0.1');

  while (!existsSync(join(hold, 'ready'))) await new Promise((r) => setTimeout(r, 300));
  const record = JSON.parse(readFileSync(join(hold, 'deployment.json'), 'utf8')) as { factory: string; indexerStartBlock: number };
  for (const a of Object.values(accounts)) {
    await rpc('anvil_impersonateAccount', [a]);
    if (a !== accounts.backup && a !== accounts.dest) await rpc('anvil_setBalance', [a, '0x' + (10n ** 19n).toString(16)]);
  }
  Object.assign(web, { NEXT_PUBLIC_FACTORY_ADDRESS: record.factory, NEXT_PUBLIC_FACTORY_BLOCK: String(record.indexerStartBlock) });

  // Same values as the prepared mainnet configuration, except the RPC. The factory has no committed record yet.
  start('indexer', 'pnpm', ['-s', '--filter', '@qeep/indexer', 'exec', 'tsx', 'src/cli.ts', 'run'], {
    ...db,
    INDEXER_CHAIN_ID: '4663',
    INDEXER_RPC_URL: RPC,
    INDEXER_FACTORY_ADDRESS: record.factory,
    INDEXER_START_BLOCK: String(record.indexerStartBlock),
    INDEXER_CONFIRMATION: 'head',
    INDEXER_CONFIRMATION_DEPTH: '20',
    INDEXER_REORG_WINDOW: '16384',
    INDEXER_RPC_BATCH: '20',
    INDEXER_MAX_RPS: '20',
    INDEXER_POLL_MS: '2000',
    INDEXER_CATCHUP_BATCH: '50000',
  });
  start('timekeeper', 'pnpm', ['-s', '--filter', '@qeep/timekeeper', 'exec', 'tsx', 'src/cli.ts'], {
    ...db,
    ...telegram,
    TIMEKEEPER_CHAIN_ID: '4663',
    TIMEKEEPER_TRANSPORT: 'telegram',
    TIMEKEEPER_POLL_MS: '5000',
    TIMEKEEPER_BOT_ADDRESS: '',
    TIMEKEEPER_FLAG_RULES: '',
    NOTIFY_LINK_ORIGIN: 'https://qeep.invalid',
    NOTIFY_TIMEZONE: 'UTC',
  });
  const server = { ...web, ...db, API_CHAIN_IDS: '4663', TELEGRAM_BOT_USERNAME: '', TELEGRAM_BOT_TOKEN: '', TELEGRAM_WEBHOOK_SECRET: secret };
  execFileSync('pnpm', ['exec', 'next', 'build'], { stdio: 'inherit', env: { ...process.env, ...server } });
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/fork-e2e.json', JSON.stringify({ rpc: RPC, factory: record.factory, chainId: 4663, accounts, hold, telegram: telegram.TELEGRAM_STUB_URL, webhookSecret: secret }, null, 2));
  start('web', 'pnpm', ['exec', 'next', 'start', '--port', String(WEB_PORT)], { ...server, ...telegram }, process.cwd());
}

main().catch((e) => {
  console.error(e);
  void stop(1);
});
