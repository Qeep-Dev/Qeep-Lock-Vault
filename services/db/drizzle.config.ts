import { defineConfig } from 'drizzle-kit';

// Generates versioned SQL migrations from src/schema.ts. Tables are unqualified; the migration runner
// creates the target schema (QEEP_DB_SCHEMA) and sets search_path before applying them.
export default defineConfig({ dialect: 'postgresql', schema: './src/schema.ts', out: './migrations' });
