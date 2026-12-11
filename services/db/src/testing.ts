/*
 * Test databases. Default: PGlite, an in-process Postgres with no server and no credentials.
 * With TEST_DATABASE=supabase: DATABASE_URL from the environment or services/.env.local, schema
 * "qeep_test" only, dropped and re-migrated for every test file. No other schema is ever touched.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate as pgliteMigrate } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import { connectPg, sslConfig, type Db, type DbHandle } from './client';
import { MIGRATIONS_FOLDER, MIGRATIONS_TABLE, RESETTABLE_SCHEMA, assertResettable, migratePg } from './migrate-lib';
import * as schema from './schema';

export const TEST_SCHEMA = RESETTABLE_SCHEMA;

export function testDatabaseKind(): 'pglite' | 'supabase' {
  return process.env.TEST_DATABASE === 'supabase' ? 'supabase' : 'pglite';
}

function supabaseUrl(): string {
  const envFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE=supabase needs DATABASE_URL (services/.env.local).');
  return url;
}

export async function createTestDb(): Promise<DbHandle> {
  if (testDatabaseKind() === 'supabase') {
    const url = supabaseUrl();
    assertResettable(TEST_SCHEMA);
    const admin = new pg.Client({ connectionString: url, ssl: sslConfig() });
    await admin.connect();
    try {
      await admin.query(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
    } finally {
      await admin.end();
    }
    await migratePg(url, TEST_SCHEMA);
    return connectPg(url, TEST_SCHEMA, { max: 4 });
  }
  const client = new PGlite();
  await client.exec(`CREATE SCHEMA "${TEST_SCHEMA}"; SET search_path TO "${TEST_SCHEMA}";`);
  await pgliteMigrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER, migrationsSchema: TEST_SCHEMA, migrationsTable: MIGRATIONS_TABLE });
  const db = drizzle(client, { schema }) as unknown as Db;
  return { db, schema: TEST_SCHEMA, kind: 'pglite', close: () => client.close() };
}

/** Re-applies migrations on an existing test handle; used to prove re-runs are no-ops. */
export async function remigrate(h: DbHandle): Promise<void> {
  if (h.kind === 'pg') return migratePg(supabaseUrl(), h.schema);
  await pgliteMigrate(h.db as never, { migrationsFolder: MIGRATIONS_FOLDER, migrationsSchema: h.schema, migrationsTable: MIGRATIONS_TABLE });
}
