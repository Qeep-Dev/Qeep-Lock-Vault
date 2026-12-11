/*
 * CLI:
 *   pnpm indexer:run -- --fixture basic [--once]   seed a non-production schema from the fixture chain
 *   pnpm indexer:run                               RPC mode (P3: needs DR-40/DR-51 endpoints)
 *   pnpm indexer:rebuild -- --chain <id>           clear derived rows and replay canonical events
 * Reads DATABASE_URL and QEEP_DB_SCHEMA from the environment or services/.env.local.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { connectPg, schemaName, withTx } from '@qeep/db';
import { basicLifecycle, INDEXER_CONFIG, newChain } from '../fixtures/scenarios';
import { rebuildChain } from './derive';
import { Indexer } from './ingest';
import { runLoop } from './loop';

const envFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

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

try {
  if (cmd === 'run') {
    const fixture = flag('fixture');
    if (fixture !== undefined) {
      if (fixture !== 'basic') fail('Known fixtures: basic');
      if (schema === 'qeep') fail('Refusing to write simulated fixture data into the "qeep" schema. Use QEEP_DB_SCHEMA=qeep_dev or qeep_test.');
      const ix = new Indexer(h, basicLifecycle(newChain()), { ...INDEXER_CONFIG, log: console.log });
      const steps = await ix.runUntilIdle();
      console.log(`Fixture indexed into "${schema}": ${steps.length} steps, checkpoint ${(await ix.checkpoint())?.block}. Data is marked simulated (source_kind=fixture).`);
    } else {
      fail('RPC indexing is not available in Phase 2. It needs the compiled ABI and chain endpoints (P3, DR-40, DR-51).');
      // P3: const ix = new Indexer(h, new RpcChainSource(...), config); await runLoop(ix, { pollMs: 2000 });
      void runLoop;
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
