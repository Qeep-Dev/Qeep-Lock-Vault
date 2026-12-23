import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

/* Launch screen of the installed app (components/live/Splash.tsx), run by playwright.live.config.ts. */
const standalone = () => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (q: string) => (q.includes('display-mode: standalone') ? ({ ...real('all'), matches: true } as MediaQueryList) : real(q));
  // Every phase of the launch screen, so a slow screenshot cannot miss the short last one.
  const w = window as unknown as { phases: (string | null)[] };
  w.phases = [];
  new MutationObserver(() => w.phases.push(document.documentElement.getAttribute('data-splash'))).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-splash'] });
};

test('the installed app opens with the launch screen, once per launch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app'); // warm up the dev server; a browser tab has no launch screen
  await expect(page.locator('#viewTitle')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-splash');

  await page.addInitScript(standalone);
  await page.goto('/app', { waitUntil: 'commit' });
  await expect(page.getByTestId('launch')).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'test-results/live-launch.png' });
  await expect(page.getByTestId('launch')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { phases: (string | null)[] }).phases)).toEqual(['on', 'leaving', null]);
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#F0EBDF');
  await page.reload();
  await expect(page.locator('#viewTitle')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-splash');
});

test('home: the create and restore cards line up', async ({ page }) => {
  await page.goto('/app');
  const cards = page.locator('.page__grid > .card');
  await expect(cards).toHaveCount(2);
  const [a, b] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
  expect(b.y).toBeCloseTo(a.y, 0);
  expect(b.height).toBeCloseTo(a.height, 0);
  await page.screenshot({ path: 'test-results/live-home.png' });
});

for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
  test(`XS-07: a network failure is explained in plain words (${vp.name})`, async ({ page }) => {
    const { rpc } = JSON.parse(readFileSync('test-results/live-e2e.json', 'utf8')) as { rpc: string };
    await page.setViewportSize(vp);
    await page.route((u) => u.origin === new URL(rpc).origin, (r) => r.abort());
    await page.goto(`/app/v/31337/0x${'a1'.repeat(20)}/overview`);
    const card = page.getByTestId('rpc-error');
    await expect(card).toContainText('We can’t reach the network right now', { timeout: 30_000 });
    await expect(card).not.toContainText(/http|viem|eth_/i);
    await page.screenshot({ path: `test-results/live-rpc-error-${vp.name}.png` });

    await page.goto('/app');
    await page.locator('#openAddr').fill('0x' + 'a1'.repeat(20));
    await page.getByRole('button', { name: 'Open vault' }).click();
    await expect(page.locator('#openAddrErr')).toContainText('The network is not responding', { timeout: 30_000 });

    // The network is back: "Try again" gets an answer, here that no vault exists at this address.
    await page.unrouteAll();
    await page.goto(`/app/v/31337/0x${'a1'.repeat(20)}/overview`);
    await expect(card).toContainText('No vault at this address', { timeout: 30_000 });
    await expect(card.getByRole('link', { name: 'All vaults' })).toBeVisible();
  });
}
