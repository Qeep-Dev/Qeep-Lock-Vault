import { expect, test } from '@playwright/test';
import { appReady } from './helpers';

/* AC-35 (manifest and offline shell part). Installability itself is checked separately (Lighthouse/CDP). */
test('manifest matches DESIGN_SYSTEM.md section 14', async ({ request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m).toMatchObject({ name: 'QEEP', short_name: 'QEEP', display: 'standalone', start_url: '/demo/overview', background_color: '#F0EBDF', theme_color: '#F0EBDF' });
  const sizes = m.icons.map((i: { sizes: string; purpose: string }) => i.sizes + ':' + i.purpose);
  expect(sizes).toEqual(['192x192:any', '512x512:any', '512x512:maskable']);
  for (const i of m.icons) expect((await request.get(i.src)).status()).toBe(200);
});

test('service worker registers and never caches API or cross-origin requests', async ({ page, request }) => {
  await page.goto('/app');
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toMatch(/\/$/);
  const sw = await (await request.get('/sw.js')).text();
  expect(sw).toContain("url.pathname.startsWith('/api/')) return;");
  expect(sw).toContain('if (url.origin !== self.location.origin) return;');
});

test('offline: /app shows the Offline banner and keeps actions disabled; navigation gets the offline page', async ({ page, context }) => {
  await page.goto('/app');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();   // controlled by the service worker from here
  await expect(page.locator('[data-testid="live-status"]')).toContainText('Live vault access isn’t available yet. Try the QEEP demo.');
  await context.setOffline(true);
  await expect(page.locator('[data-testid="offline-banner"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check address' })).toBeDisabled();
  await page.goto('/how-it-works').catch(() => {});
  await expect(page.locator('h1')).toHaveText('You are offline');
  await context.setOffline(false);
});

test('reopening the demo vault starts from the preloaded vault (memory-only state, UF-01)', async ({ page }) => {
  await page.goto('/demo/deposit');
  await appReady(page, 'Deposit');
  await page.locator('#b-dep').click();
  await expect(page.locator('.toast b', { hasText: 'Deposit added' })).toBeVisible();
  await page.reload();
  await appReady(page, 'Deposit');
  await expect(page.locator('#appView .asset', { hasText: 'Ether' }).first().locator('.asset__bal b')).toHaveText('2.40 ETH');
});
