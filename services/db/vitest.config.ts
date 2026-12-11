import { defineConfig } from 'vitest/config';

// Test files share one database when TEST_DATABASE=supabase, so they never run in parallel.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000 } });
