import { defineConfig, devices } from '@playwright/test';

/*
 * E2E against a production build: `pnpm build && pnpm test:e2e`.
 * PORT selects the server; the prod-check project expects a build with indexing enabled on 3001.
 */
const port = Number(process.env.PORT || 3000);

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list'], ['json', { outputFile: 'test-results/report.json' }]],
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  webServer: process.env.NO_SERVER ? undefined : {
    command: `pnpm exec next start --port ${port}`,
    port,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /prod-check|parity|mobile|live|wallet|alerts|launch|fork\.spec/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec/ },
    { name: 'parity', use: { ...devices['Desktop Chrome'] }, testMatch: /parity\.spec/ },
    { name: 'prod-check', use: { ...devices['Desktop Chrome'] }, testMatch: /prod-check\.spec/ },
  ],
});
