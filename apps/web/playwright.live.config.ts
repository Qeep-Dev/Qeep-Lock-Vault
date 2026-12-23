import { defineConfig, devices } from '@playwright/test';

/*
 * Live app E2E on local anvil: `pnpm test:e2e:live`. The web server script starts anvil (127.0.0.1:8547),
 * deploys the factory, and runs `next dev` on 3005 with NEXT_PUBLIC_QEEP_ENV=dev. No public network is used.
 * `LIVE_VIDEO=1` records every test. `LIVE_PROD=1` runs the same tests on a production build. The service worker is blocked so that tests can mock the API.
 */
const port = Number(process.env.LIVE_WEB_PORT || 3005);

export default defineConfig({
  testDir: './e2e',
  testMatch: /(live|wallet|alerts|launch)\.spec/,
  timeout: 420_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'test-results/live-report.json' }]],
  use: { actionTimeout: 60_000, baseURL: `http://localhost:${port}`, trace: 'retain-on-failure', acceptDownloads: true, serviceWorkers: 'block', video: process.env.LIVE_VIDEO ? 'on' : 'off', ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
  webServer: {
    command: 'pnpm exec tsx scripts/live-e2e-server.ts',
    port,
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
