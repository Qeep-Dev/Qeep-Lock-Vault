import { expect, test, type Page } from '@playwright/test';
import { appReady } from './helpers';

/*
 * The ordinary prototype journey (Phase 1 step 3): create a demo vault, deposit, request two
 * withdrawals, cancel one, extend the other through the demo Timekeeper, execute it when ready,
 * then simulate Spill. Balances and activity are checked after each relevant action.
 * Demo time is accelerated (1 hour = 15 s, Timekeeper 8 hours = 10 s); the test clock skips ahead.
 */

const toast = (page: Page, title: string) => page.locator('.toast b', { hasText: title }).first();
const balance = (page: Page, sym: string) => page.locator('#appView .asset', { hasText: sym }).first().locator('.asset__bal b');
const activity = (page: Page) => page.locator('#appView .act__x b');

async function nav(page: Page, view: string, title: string) {
  await page.locator(`.side__nav a[data-nav="${view}"]`).click();
  await appReady(page, title);
}

test('preloaded demo vault opens with the prototype data', async ({ page }) => {
  await page.goto('/demo/overview');
  await appReady(page, 'Overview');
  await expect(page.locator('#appView .vsum__k')).toContainText('Preloaded demo vault');
  await expect(balance(page, 'Ether')).toHaveText('2.40 ETH');
  await expect(balance(page, 'Example Token')).toHaveText('1,200.00 EXM');
  await expect(balance(page, 'Acme Corp')).toHaveText('8.00 ACME');
  await expect(page.locator('#appView .vsum__facts')).toContainText('1,022 of 1,024');
  await expect(activity(page).first()).toHaveText('W-01 cancelled with Q-Key');
});

test('full demo journey: setup, deposit, request x2, cancel, extend, execute, Spill', async ({ page }) => {
  await page.clock.install();
  await page.goto('/demo/setup');
  await appReady(page, 'Create demo vault');

  // 1. Setup: 5 steps, demo Q-Key, 1-hour default Drip, example backup address, one Timekeeper.
  await page.locator('#b-sgen').click();
  await page.clock.fastForward(2000);
  await expect(page.locator('#appView .note--ok')).toContainText('Demo Q-Key ready.');
  await page.locator('#b-snext').click();
  await page.locator('label:has(#su-drip-1h)').click();
  await page.locator('#b-snext').click();
  await page.locator('#b-suexb').click();
  await page.locator('#b-snext').click();
  await page.locator('#b-sutkex').click();
  await page.locator('#b-sutkadd').click();
  await expect(page.locator('#appView .tkrow')).toHaveCount(1);
  await page.locator('#b-snext').click();
  await expect(page.locator('#suT')).toHaveText('Review and create');
  await page.locator('#b-snext').click();
  await page.clock.fastForward(1200);
  await expect(page.locator('#resultTitle')).toHaveText('Demo vault created');
  await page.locator('#resultGo').click();
  await expect(page).toHaveURL(/\/demo\/deposit$/);
  await appReady(page, 'Deposit');
  await expect(balance(page, 'Ether')).toHaveText('0.00 ETH');

  // 2. Deposit 3.00 ETH.
  await page.locator('#d-amount').fill('3.00');
  await page.locator('#b-dep').click();
  await page.clock.fastForward(1000);
  await expect(toast(page, 'Deposit added')).toBeVisible();
  await expect(balance(page, 'Ether')).toHaveText('3.00 ETH');

  // 3. Two withdrawal requests: the 0.50 ETH example and 1.00 ETH.
  await nav(page, 'withdrawals', 'Withdrawals');
  await page.locator('#b-wex').click();
  await page.locator('#b-wsub').click();
  await expect(page.locator('#authTitle')).toHaveText('Authorize this withdrawal');
  await expect(page.locator('#authBody')).toContainText('One-time key 1 of 1,024.');
  await page.locator('#authGo').click();
  await page.clock.fastForward(1000);
  await expect(toast(page, 'Withdrawal requested')).toBeVisible();
  await expect(page.locator('#req-W-01 .tag')).toHaveText('Pending');

  await page.locator('#w-amount').fill('1.00');
  await page.locator('#b-wsub').click();
  await page.locator('#authGo').click();
  await page.clock.fastForward(1000);
  await expect(page.locator('#req-W-02 .tag')).toHaveText('Pending');
  await expect(page.locator('[data-badge-for="withdrawals"]').first()).toHaveText('2');
  await expect(page.locator('label:has(#w-asset-ETH) .choice__s')).toHaveText('1.50 available');

  // 4. Cancel W-01 with the Q-Key. Funds stay; balance unchanged.
  await page.locator('#b-cq-W-01').click();
  await page.clock.fastForward(1000);
  await expect(toast(page, 'Withdrawal cancelled')).toBeVisible();
  await expect(page.locator('#appView .hist', { hasText: 'W-01' })).toContainText('Cancelled with Q-Key. Nothing left the vault.');

  // 5. The demo Timekeeper extends W-02 once.
  await page.locator('#b-tk-W-02').click();
  await page.clock.fastForward(1000);
  await expect(page.locator('#req-W-02 .tag')).toHaveText('Extended');
  await expect(page.locator('#b-tk-W-02')).toBeDisabled();

  // 6. After the Drip (15 s) plus the extension (10 s), anyone can execute W-02.
  await expect(page.locator('#b-ex-W-02')).toBeDisabled();
  await page.clock.fastForward('00:30');
  await expect(page.locator('#req-W-02 .tag')).toHaveText('Ready to execute');
  await page.locator('#b-ex-W-02').click();
  await page.clock.fastForward(1000);
  await expect(toast(page, 'Withdrawal executed')).toBeVisible();
  await expect(page.locator('#appView .hist', { hasText: 'W-02' })).toContainText('Executed after the Drip. 1.00 ETH left the vault.');

  await nav(page, 'overview', 'Overview');
  await expect(balance(page, 'Ether')).toHaveText('2.00 ETH');
  await expect(page.locator('#appView .vsum__state')).toHaveText('Locked. Nothing is waiting to leave.');
  await expect(page.locator('#appView .vsum__facts')).toContainText('1,021 of 1,024');
  const acts = await activity(page).allTextContents();
  expect(acts.slice(0, 5)).toEqual([
    'W-02 executed: 1.00 ETH sent to 0x7a3F…c21E',
    'W-02 finished its Drip and is ready to execute',
    expect.stringMatching(/^Timekeeper 0x91B4…7dA0 extended W-02 by 8 hours$/),
    'W-01 cancelled with Q-Key',
    'W-02 requested: 1.00 ETH to 0x7a3F…c21E',
  ]);

  // 7. Emergency Spill: everything to the backup address.
  await nav(page, 'security', 'Security');
  await page.locator('#b-spill').click();
  await expect(page.locator('#spillKeep')).toBeFocused();
  await page.locator('#spillGo').click();
  await page.clock.fastForward(1200);
  await expect(page.locator('#spillTitle')).toHaveText('Spill complete');
  await expect(page.locator('#spillBody')).toContainText('2.00 ETH');
  await page.locator('#spillDone').click();
  await expect(page.locator('#b-spill')).toBeDisabled();
  await nav(page, 'overview', 'Overview');
  await expect(balance(page, 'Ether')).toHaveText('0.00 ETH');
  await expect(activity(page).first()).toHaveText(/^Emergency Spill: all assets sent to backup 0x8Ab3…60Ef$/);
});

test('form validation and keyboard: invalid amount shows inline error and an error toast', async ({ page }) => {
  await page.goto('/demo/withdrawals');
  await appReady(page, 'Withdrawals');
  await page.locator('#w-amount').fill('99');
  await page.locator('#b-wsub').click();
  await expect(page.locator('#w-amount-err')).toHaveText('Only 2.40 ETH is available to request.');
  await expect(page.locator('#w-amount')).toBeFocused();
  await expect(page.locator('.toast--err')).toContainText('Request not sent');
});

test('Reset demo brings the preloaded vault back', async ({ page }) => {
  await page.clock.install();
  await page.goto('/demo/deposit');
  await appReady(page, 'Deposit');
  await page.locator('#b-dep').click();
  await page.clock.fastForward(1000);
  await expect(balance(page, 'Ether')).toHaveText('3.40 ETH');
  await page.locator('.side button[data-action="reset-demo"]').click();
  await page.clock.fastForward(1000);
  await expect(toast(page, 'Demo reset')).toBeVisible();
  await expect(balance(page, 'Ether')).toHaveText('2.40 ETH');
});
