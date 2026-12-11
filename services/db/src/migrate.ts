/*
 * CLI: pnpm db:migrate
 * Requires DATABASE_URL (session-capable) and QEEP_DB_TARGET_CONFIRM equal to the Supabase project ref
 * (or the host for other targets), so migrations never land on an unintended database.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { schemaName } from './client';
import { migratePg } from './migrate-lib';
import { confirmationValue, describeTarget } from './target';

const envFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Put it in services/.env.local (never commit it).');
  process.exit(2);
}
const target = describeTarget(url);
const expected = confirmationValue(target);
if (process.env.QEEP_DB_TARGET_CONFIRM !== expected) {
  console.error(`Refusing to migrate: set QEEP_DB_TARGET_CONFIRM=${expected} after checking the target with pnpm db:verify-target.`);
  process.exit(2);
}
if (target.pooler === 'transaction') {
  console.error('Refusing to migrate through the transaction pooler (port 6543). Use the direct or session connection.');
  process.exit(2);
}
const schema = schemaName();
const { readFileSync } = await import('node:fs');
const caFile = process.env.DATABASE_SSL_CA_FILE;
await migratePg(url, schema, caFile ? { ca: readFileSync(caFile, 'utf8'), rejectUnauthorized: true } : undefined);
console.log(`Migrations applied to schema "${schema}" on ${target.host} (${target.supabaseRef ?? 'non-Supabase'}).`);
