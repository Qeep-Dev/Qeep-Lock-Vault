import { expect, test } from '@playwright/test';

/* Phase 1 copy decisions (DR-54). Fixture previews are labelled as simulated. */
test('/app entry uses the approved status copy and a clear demo action', async ({ page }) => {
  await page.goto('/app');
  await expect(page.locator('#stT')).toHaveText('Live vault access isn’t available yet. Try the QEEP demo.');
  const cta = page.getByRole('link', { name: 'Try the demo' });
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('href', '/demo/overview');
  await expect(page.getByText('Coming to testnet.').first()).toBeVisible();
});

test('/app/states uses the approved state copy and labels every preview as simulated', async ({ page }) => {
  await page.goto('/app/states');
  await expect(page.getByText('Switch to Robinhood Chain to continue.')).toBeVisible();
  await expect(page.getByText('Syncing. Showing vault data as of block 1,234,567.')).toBeVisible();
  await expect(page.getByText('Use your Q-Key on one device at a time.')).toBeVisible();
  const cards = page.locator('.state-card');
  const labels = page.locator('.state-card .mock');
  await expect(labels).toHaveCount(await cards.count());
  for (const t of await labels.allTextContents()) expect(t).toMatch(/^Simulated/);
  await expect(page.locator('body')).not.toContainText(/\bmock\b/i);
});
