import { expect, test, type Page } from '@playwright/test';

/*
 * In-app alerts (bell and deposit toast) on the live app, run by playwright.live.config.ts. There is no indexer in
 * this setup, so the activity API is mocked; the vault address need not exist on the chain.
 */
const VAULT = '0x' + 'a1'.repeat(20);
const FROM = '0x' + 'c3'.repeat(20);
const ev = (event: string, args: Record<string, string>, block: number, at: number, contract = VAULT) => ({
  kind: 'x', event, contract, blockNumber: block, blockTime: new Date(at).toISOString(), txHash: '0x' + block.toString(16).padStart(64, '0'), logIndex: 0, args,
});

async function mockActivity(page: Page, items: unknown[]) {
  await page.route('**/api/v1/vaults/**/activity**', (r) => r.fulfill({ json: { data: items, meta: {} } }));
}

for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
  test(`bell and deposit toast (${vp.name})`, async ({ page }) => {
    await page.setViewportSize(vp);
    const past = Date.now() - 3_600_000;
    const items = [ev('EthReceived', { from: FROM, amount: '1000000000000000' }, 10, past)];
    await mockActivity(page, items);
    await page.goto(`/app/v/31337/${VAULT}/overview`);
    const bell = page.getByTestId('alerts-bell');
    await expect(bell).toHaveAccessibleName('Notifications');
    await expect(page.getByTestId('deposit-toast')).toHaveCount(0);

    // A deposit and an unlisted token arrive while the app is open: one toast, two unread.
    items.unshift(
      ev('Transfer', { from: FROM, to: VAULT, value: '999' }, 12, Date.now() + 60_000, '0x' + 'ee'.repeat(20)),
      ev('EthReceived', { from: FROM, amount: '250000000000000000' }, 11, Date.now() + 60_000),
    );
    const toast = page.getByTestId('deposit-toast');
    await expect(toast).toHaveCount(1, { timeout: 40_000 });
    await expect(toast).toContainText('Deposit received');
    await expect(toast).toContainText('0.25 ETH from 0xc3c3…c3c3');
    await expect(bell).toHaveAccessibleName('Notifications, 2 unread');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `/tmp/qeep-preview/alerts-toast-${vp.name}.png` });
    await toast.getByRole('button', { name: 'Dismiss' }).click();
    await expect(toast).toHaveCount(0);

    await bell.click();
    const panel = page.getByTestId('alerts-panel');
    await expect(panel.getByText('Unlisted token received')).toBeVisible();
    await expect(panel.locator('li')).toHaveCount(3);
    await expect(panel.locator('li.is-new')).toHaveCount(2);
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
    await page.screenshot({ path: `/tmp/qeep-preview/alerts-panel-${vp.name}.png` });
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(bell).toBeFocused();
    await expect(bell).toHaveAccessibleName('Notifications');

    // Read state survives a reload, and old deposits do not toast again.
    items.forEach((i) => (i.blockTime = new Date(past).toISOString()));
    await page.reload();
    await bell.click();
    await expect(panel.locator('li')).toHaveCount(3);
    await expect(panel.locator('li.is-new')).toHaveCount(0);
    await expect(page.getByTestId('deposit-toast')).toHaveCount(0);
  });
}
