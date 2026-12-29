import { expect, test } from '@playwright/test';
import { appReady, landingReady } from './helpers';

/* Mobile behavior from DESIGN_SYSTEM.md section 5 (Pixel 7, 412 px wide). */
test('landing on mobile: island shows logo and CTA, primary nav hidden, demo works', async ({ page }) => {
  await page.goto('/');
  await landingReady(page);
  await expect(page.locator('.site-nav')).toBeHidden();
  await expect(page.locator('#launchApp')).toBeVisible();
  await page.locator('#heroCta').click();
  await expect(page.locator('#dripPanel .tag')).toHaveText('Pending');
});

test('demo vault on mobile: sticky top bar and 4-tab bar replace the sidebar', async ({ page }) => {
  await page.goto('/demo/overview');
  await appReady(page, 'Overview');
  await expect(page.locator('.side')).toBeHidden();
  await expect(page.locator('.apptop')).toBeVisible();
  await expect(page.locator('.tabbar .tab')).toHaveCount(4);
  await page.locator('.tabbar a[data-nav="withdrawals"]').click();
  await appReady(page, 'Withdrawals');
  await expect(page).toHaveURL(/\/demo\/withdrawals$/);
  await expect(page.locator('.democtl')).toBeVisible();
});

test('an unknown address shows the QEEP 404 page and fits the screen', async ({ page }) => {
  const res = await page.goto('/no-such-page');
  expect(res!.status()).toBe(404);
  await expect(page).toHaveTitle('Page not found · QEEP');
  await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to website', exact: true })).toHaveAttribute('href', '/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('/app on mobile shows status and the demo path', async ({ page }) => {
  await page.goto('/app');
  await expect(page.locator('[data-testid="live-status"]')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Try the demo' }).first()).toBeVisible();
});
