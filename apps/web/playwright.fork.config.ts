import { defineConfig, devices } from '@playwright/test';

/*
 * Full mainnet rehearsal on a local fork of chain 4663: `FORK_RPC_URL=<mainnet RPC> pnpm --filter @qeep/web test:e2e:fork`.
 * scripts/fork-e2e-server.ts starts the fork, the real deployment scripts, a temporary PostgreSQL, the indexer, the
 * Timekeeper, a Telegram stand-in, and a production build of the mainnet app. The mainnet RPC is only read.
 */
const port = Number(process.env.LIVE_WEB_PORT || 3006);
process.env.LIVE_CFG = 'test-results/fork-e2e.json';

export default defineConfig({
  testDir: './e2e',
  testMatch: /fork\.spec/,
  timeout: 600_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: { actionTimeout: 60_000, baseURL: `http://localhost:${port}`, trace: 'retain-on-failure', acceptDownloads: true, serviceWorkers: 'block', ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
  outputDir: 'test-results/fork-out',
  webServer: { command: 'exec node_modules/.bin/tsx scripts/fork-e2e-server.ts', url: `http://localhost:${port}/app`, reuseExistingServer: false, timeout: 420_000, stdout: 'pipe', gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 } },
});
