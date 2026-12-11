/*
 * CLI: pnpm db:verify-target
 * Prints a redacted description of DATABASE_URL and what already exists on it. Read-only.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { schemaName } from './client';
import { confirmationValue, describeTarget } from './target';

const envFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Put it in services/.env.local (never commit it).');
  process.exit(2);
}
const t = describeTarget(url);
const caFile = process.env.DATABASE_SSL_CA_FILE;
const client = new pg.Client({ connectionString: url, ssl: caFile ? { ca: readFileSync(caFile, 'utf8'), rejectUnauthorized: true } : undefined });
await client.connect();
try {
  await client.query('SET default_transaction_read_only = on');
  const info = await client.query<{ db: string; version: string }>('SELECT current_database() AS db, version() AS version');
  const schemas = await client.query<{ schema: string; tables: string }>(`
    SELECT n.nspname AS schema, count(c.oid)::text AS tables
    FROM pg_namespace n LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind = 'r'
    WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
    GROUP BY n.nspname ORDER BY n.nspname`);
  console.log(JSON.stringify({
    host: t.host, port: t.port, connection: t.pooler, user: t.user, supabaseProjectRef: t.supabaseRef,
    database: info.rows[0].db, serverVersion: info.rows[0].version.split(' on ')[0],
    configuredSchema: schemaName(), schemas: schemas.rows,
    confirmWith: `QEEP_DB_TARGET_CONFIRM=${confirmationValue(t)}`,
  }, null, 2));
} finally {
  await client.end();
}
