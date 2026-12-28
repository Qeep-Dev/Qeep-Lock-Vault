/*
 * CLI:
 *   pnpm indexer:run -- --fixture basic [--once]   seed a non-production schema from the fixture chain
 *   pnpm indexer:run [-- --once]                   RPC mode: INDEXER_RPC_URL (or QEEP_TESTNET_RPC_URL), INDEXER_CHAIN_ID,
 *                                                  INDEXER_FACTORY_ADDRESS, INDEXER_START_BLOCK, optional INDEXER_CONFIRMATION
 *                                                  (safe|head), INDEXER_CONFIRMATION_DEPTH, INDEXER_REORG_WINDOW,
 *                                                  INDEXER_RPC_BATCH, INDEXER_MAX_RPS, INDEXER_MAX_LOG_RANGE, INDEXER_POLL_MS
 *   pnpm indexer:rebuild -- --chain <id>           clear derived rows and replay canonical events
 * The factory and the start block default to deployments/<chainId>.json. Reads DATABASE_URL and QEEP_DB_SCHEMA from
 * the environment, services/.env.local, or the file named by QEEP_ENV_FILE.
 */
import { existsSync, readFileSync } from 'node:fs';
import { assertChainIsolated, connectPg, loadServiceEnv, MAINNET_CHAIN_ID, schemaName, withTx } from '@qeep/db';
import { basicLifecycle, INDEXER_CONFIG, newChain } from '../fixtures/scenarios';
import { rebuildChain } from './derive';
import { Indexer } from './ingest';
import { runLoop } from './loop';
import { RpcChainSource } from './rpc-source';
import type { Hex } from '@qeep/db';

loadServiceEnv();

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? (rest[i + 1] ?? '') : undefined;
};

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const url = process.env.DATABASE_URL || fail('DATABASE_URL is not set (services/.env.local).');
const schema = schemaName();
const h = connectPg(url, schema);

function intEnv(name: string, fallback?: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    if (fallback === undefined) fail(`${name} is not set.`);
    return fallback;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) fail(`${name} must be a non-negative integer.`);
  return n;
}

/** Committed deployment record of a chain, or null. */
function deploymentRecord(chainId: number): { factory: string; indexerStartBlock: number } | null {
  const file = new URL(`../../../deployments/${chainId}.json`, import.meta.url);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

async function runRpc(once: boolean) {
  const chainId = intEnv('INDEXER_CHAIN_ID');
  const rpcUrl = process.env.INDEXER_RPC_URL || (chainId === MAINNET_CHAIN_ID ? '' : process.env.QEEP_TESTNET_RPC_URL) || fail('INDEXER_RPC_URL is not set.');
  const record = deploymentRecord(chainId);
  const factory = (process.env.INDEXER_FACTORY_ADDRESS || record?.factory || '').toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(factory)) fail(`No factory address: deployments/${chainId}.json is missing and INDEXER_FACTORY_ADDRESS is not set.`);
  if (chainId === MAINNET_CHAIN_ID && record && factory !== record.factory.toLowerCase()) fail('INDEXER_FACTORY_ADDRESS differs from deployments/4663.json.');
  const confirmation = process.env.INDEXER_CONFIRMATION || 'safe';
  if (confirmation !== 'safe' && confirmation !== 'head') fail('INDEXER_CONFIRMATION must be "safe" or "head".');
  const batch = intEnv('INDEXER_RPC_BATCH', 0);
  const maxLogRange = intEnv('INDEXER_MAX_LOG_RANGE', 0);
  const maxRps = intEnv('INDEXER_MAX_RPS', 0);
  const src = await RpcChainSource.connect(rpcUrl, chainId, {
    batch: batch || undefined,
    maxLogRange: maxLogRange || undefined,
    maxRequestsPerSecond: maxRps || undefined,
  });
  await assertChainIsolated(h, chainId);
  const ix = new Indexer(h, src, {
    chainId,
    factory: factory as Hex,
    startBlock: intEnv('INDEXER_START_BLOCK', record?.indexerStartBlock),
    confirmation,
    fallbackDepth: intEnv('INDEXER_CONFIRMATION_DEPTH', 20),
    reorgWindow: intEnv('INDEXER_REORG_WINDOW', 256),
    // Blocks at or below `safe` cannot reorg; read them in large sparse steps (0 turns this off).
    catchUpBatch: intEnv('INDEXER_CATCHUP_BATCH', 50_000),
    log: console.log,
  });
  console.log(`Indexing chain ${chainId} into "${schema}" (confirmation ${confirmation}).`);
  if (once) {
    const steps = await ix.runUntilIdle();
    console.log(`Caught up: ${steps.length} steps, checkpoint ${(await ix.checkpoint())?.block}.`);
    return;
  }
  const stop = new AbortController();
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => stop.abort());
  await runLoop(ix, { pollMs: intEnv('INDEXER_POLL_MS', 2000), signal: stop.signal });
}

try {
  if (cmd === 'run') {
    const fixture = flag('fixture');
    if (fixture !== undefined) {
      if (fixture !== 'basic') fail('Known fixtures: basic');
      if (schema !== 'qeep_dev' && schema !== 'qeep_test') fail(`Refusing to write simulated fixture data into the "${schema}" schema. Use QEEP_DB_SCHEMA=qeep_dev or qeep_test.`);
      const ix = new Indexer(h, basicLifecycle(newChain()), { ...INDEXER_CONFIG, log: console.log });
      const steps = await ix.runUntilIdle();
      console.log(`Fixture indexed into "${schema}": ${steps.length} steps, checkpoint ${(await ix.checkpoint())?.block}. Data is marked simulated (source_kind=fixture).`);
    } else {
      await runRpc(rest.includes('--once'));
    }
  } else if (cmd === 'rebuild') {
    const chainId = Number(flag('chain') ?? process.env.INDEXER_CHAIN_ID);
    if (!Number.isInteger(chainId) || chainId <= 0) fail('Usage: rebuild --chain <id>');
    const n = await withTx(h, (tx) => rebuildChain(tx, chainId));
    console.log(`Rebuilt derived tables for chain ${chainId} from ${n} canonical events.`);
  } else {
    fail('Usage: cli.ts run [--fixture basic] | rebuild --chain <id>');
  }
} finally {
  await h.close();
}
