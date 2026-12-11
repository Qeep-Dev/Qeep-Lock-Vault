/*
 * Applies the committed SQL migrations into one schema. Migrations run explicitly by an operator
 * (DR-24), never at application startup. They need a session-capable connection (direct or session
 * pooler), because search_path is set once for the whole migration session.
 */
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate as pgMigrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { schemaName, sslConfig } from './client';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
export const MIGRATIONS_TABLE = '__qeep_migrations';

export async function migratePg(url: string, schemaOverride?: string, ssl: pg.ClientConfig['ssl'] = sslConfig()): Promise<void> {
  const schema = schemaName(schemaOverride);
  const client = new pg.Client({ connectionString: url, ssl });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await pgMigrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER, migrationsSchema: schema, migrationsTable: MIGRATIONS_TABLE });
  } finally {
    await client.end();
  }
}

/** Only the dedicated test schema may ever be dropped by automated tests. */
export const RESETTABLE_SCHEMA = 'qeep_test';

export function assertResettable(schema: string): void {
  if (schema !== RESETTABLE_SCHEMA) throw new Error(`Refusing to reset schema "${schema}". Only "${RESETTABLE_SCHEMA}" may be reset.`);
}

export const dropSchemaSql = (schema: string) => {
  assertResettable(schema);
  return sql.raw(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
};
