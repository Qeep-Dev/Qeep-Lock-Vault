import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { encodeAbiParameters, encodeFunctionData, pad, parseAbi, type Hex } from 'viem';
import { backUpQKey, cfg, injectWallet, noCspViolations, roomyButtons, rpc } from './live-helpers';

/*
 * Live app end-to-end on local anvil (AC-26, AC-30, UF-04, UF-05, UF-07, UF-08, UF-10, UF-12, UF-13, UF-14, UF-16, UF-17,
 * UF-20).
 * Run with `pnpm test:e2e:live` (playwright.live.config.ts starts anvil, deploys the factory, and runs next dev).
 *
 * The "wallet" is a minimal EIP-1193 provider injected into the page that forwards every call to anvil and uses
 * anvil's unlocked test account, so no private key exists anywhere in the test. The Q-Key is real: generated,
 * backed up, encrypted, and used for WOTS+ signatures in the browser.
 */

/** Records, in the page, when the first balance and each toast change, to measure how far apart they appear. */
async function watchSync(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __sync: { balance: number; toast: Record<string, number>; bell: number }; __syncObs?: MutationObserver };
    w.__syncObs?.disconnect();
    w.__sync = { balance: 0, toast: {}, bell: 0 };
    const bal = () => document.querySelector('.asset__bal b')?.textContent ?? '';
    const bell = () => document.querySelector('.bell__n')?.textContent ?? '';
    const [b0, n0] = [bal(), bell()];
    const seen = new Set([...document.querySelectorAll('[data-testid="event-toast"]')]);
    w.__syncObs = new MutationObserver(() => {
      if (!w.__sync.balance && bal() !== b0) w.__sync.balance = performance.now();
      if (!w.__sync.bell && bell() !== n0) w.__sync.bell = performance.now();
      for (const t of document.querySelectorAll<HTMLElement>('[data-testid="event-toast"]')) {
        if (seen.has(t)) continue;
        seen.add(t);
        w.__sync.toast[t.dataset.kind!] ??= performance.now();
      }
    });
    w.__syncObs.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}
/** The toast and bell must follow or precede the new balance by at most 500 ms. */
async function expectSynced(page: Page, kind: string) {
  const read = () => page.evaluate(() => (window as unknown as { __sync: { balance: number; toast: Record<string, number>; bell: number } }).__sync);
  await expect.poll(async () => { const s = await read(); return !!(s.balance && s.bell && s.toast[kind]); }, { timeout: 30_000 }).toBe(true);
  const s = await read();
  console.log(`sync ${kind}: toast ${Math.round(s.toast[kind] - s.balance)} ms, bell ${Math.round(s.bell - s.balance)} ms from the balance`);
  expect(Math.abs(s.toast[kind] - s.balance)).toBeLessThan(500);
  expect(Math.abs(s.bell - s.balance)).toBeLessThan(500);
}

let PASS = '';
test.afterEach(noCspViolations);

test('create a vault, deposit, request, cancel, execute, spill, then restore on a new device', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const accounts = await rpc<string[]>('eth_accounts');
  const [, payer, backup, cancelOnly, dest, timekeeper] = accounts;
  await injectWallet(page, payer);
  await page.route('**/api/v1/prices', (r) => r.fulfill({ json: { data: { ethUsd: 1500, observedAt: new Date().toISOString() } } }));

  // UF-04: setup
  await page.goto('/app');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'QEEP app' })).toBeVisible();
  await expect(page.getByText('No vaults on this device.')).toBeVisible();
  await roomyButtons(page, 'home');
  await page.getByRole('link', { name: 'Create a vault' }).first().click();
  await page.waitForURL(/\/app\/setup/);
  await page.waitForLoadState('networkidle');
  // Retry until hydration has attached the handler (next dev compiles on first request).
  await expect(async () => {
    await page.getByRole('button', { name: 'Create Q-Key' }).click({ timeout: 2000 });
    await expect(page.getByText(/Deriving 1,024|Building the Merkle tree|Root ready/)).toBeVisible({ timeout: 2000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/live-derive.png' });
  }).toPass({ timeout: 120_000 });
  const { file, pass } = await backUpQKey(page);
  PASS = pass;
  await roomyButtons(page, 'setup: Drip');
  await page.getByText('1 hour', { exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('#ba').fill(backup);
  await page.locator('#ca').fill(cancelOnly);
  await roomyButtons(page, 'setup: addresses');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await roomyButtons(page, 'setup: Timekeepers');
  await page.locator('#tk').fill(timekeeper);
  await page.getByRole('button', { name: 'Add Timekeeper' }).click();
  await roomyButtons(page, 'setup: Timekeeper added');
  await page.screenshot({ path: 'test-results/live-setup-timekeepers.png' });
  await page.getByRole('button', { name: 'Review' }).click();
  await page.getByTestId('connect-wallet').click();
  await page.getByRole('button', { name: 'Browser wallet' }).first().click();
  // UF-21: a name another vault on this device uses is refused before the wallet opens.
  await page.evaluate(() => localStorage.setItem('qeep:vault-name:31337:0x00000000000000000000000000000000000000aa', 'Family savings'));
  await roomyButtons(page, 'setup: review');
  await page.locator('#newVaultName').fill('family savings');
  await page.getByRole('button', { name: 'Create vault' }).click();
  await expect(page.locator('#newVaultNameE')).toContainText('already uses this name');
  await expect(page.locator('#newVaultName')).toBeFocused();
  await page.screenshot({ path: 'test-results/live-name-taken.png' });
  await page.evaluate(() => localStorage.setItem('qeep:vault-name:31337:0x00000000000000000000000000000000000000aa', 'Other vault'));
  await page.locator('#newVaultName').fill('  Family   savings ');
  await page.screenshot({ path: 'test-results/live-name-create.png', fullPage: true });
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.waitForURL(/\/app\/v\/31337\/0x[0-9a-f]{40}\/overview/, { timeout: 60_000 });
  const vault = page.url().match(/0x[0-9a-f]{40}/)![0];
  await expect(page.getByText('Locked. Nothing is waiting to leave.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('1,024 of 1,024')).toBeVisible();

  // UF-21: the name from setup is the title; rename it in place, cancel, and clear it.
  const title = page.locator('#viewTitle');
  await expect(title).toHaveText('Family savings');
  await expect(page.locator('.vaultchip')).toContainText('Family savings');
  await page.screenshot({ path: 'test-results/live-name-title.png' });
  await page.getByRole('button', { name: 'Rename vault' }).click();
  await expect(page.locator('#vaultName')).toBeFocused();
  await page.locator('#vaultName').fill('');
  await page.keyboard.press('Enter');
  await expect(title).toHaveText(/^Vault 0x/);
  await page.getByRole('button', { name: 'Rename vault' }).click();
  await page.locator('#vaultName').fill('Dropped');
  await page.keyboard.press('Escape');
  await expect(title).toHaveText(/^Vault 0x/);
  await expect(page.getByRole('button', { name: 'Rename vault' })).toBeFocused();
  await page.getByRole('button', { name: 'Rename vault' }).click();
  await page.locator('#vaultName').fill('other VAULT');
  await page.keyboard.press('Enter');
  await expect(page.locator('#vaultNameE')).toContainText('already uses this name');
  await page.locator('#vaultName').fill('Long-term stocks');
  await page.screenshot({ path: 'test-results/live-rename.png' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(title).toHaveText('Long-term stocks');

  // UF-05: a reload wipes the unlocked seed; the passphrase unlocks it again.
  await page.reload();
  await expect(page.getByTestId('unlock-panel')).toBeVisible({ timeout: 30_000 });
  await roomyButtons(page, 'unlock');
  await page.locator('#unlockPass').fill('wrong passphrase!!');
  await page.getByRole('button', { name: 'Unlock Q-Key' }).click();
  await expect(page.getByText('That passphrase did not unlock this Q-Key.')).toBeVisible({ timeout: 30_000 });
  // The eye button shows and hides the passphrase; hyphens work as well as spaces (first-release format).
  await page.locator('#unlockPass').fill(PASS.replaceAll(' ', '-'));
  await page.getByRole('button', { name: 'Show passphrase' }).click();
  await expect(page.locator('#unlockPass')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide passphrase' }).click();
  await expect(page.locator('#unlockPass')).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Unlock Q-Key' }).click();
  await expect(page.getByText('Q-Key unlocked in this tab.')).toBeVisible({ timeout: 60_000 });
  await expect(title).toHaveText('Long-term stocks'); // kept after the reload

  // UF-07: deposit 1 ETH from the wallet.
  await page.getByRole('link', { name: 'Deposit', exact: true }).first().click();
  await page.waitForURL(/\/deposit$/);
  await roomyButtons(page, 'deposit');
  await page.locator('#depAmt').fill('1');
  await watchSync(page);
  await page.getByRole('button', { name: 'Deposit ETH' }).click();
  await expect(page.locator('.asset__bal b').first()).toHaveText('1 ETH', { timeout: 30_000 });
  // The deposit alert is read from the chain (no indexer runs here) and appears together with the balance.
  const depositToast = page.getByTestId('event-toast').filter({ hasText: 'Deposit received' });
  await expect(depositToast).toContainText('1 ETH from', { timeout: 3_000 });
  await expectSynced(page, 'deposit');
  await expect(page.getByTestId('alerts-bell')).toHaveAccessibleName('Notifications, 1 unread');
  await depositToast.getByRole('button', { name: 'Dismiss' }).click();

  // A deposit sent from elsewhere, with nothing clicked on this page.
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await page.waitForURL(/\/overview$/);
  await expect(page.locator('.asset__bal b').first()).toHaveText('1 ETH', { timeout: 30_000 });
  await watchSync(page);
  await rpc('eth_sendTransaction', [{ from: payer, to: vault, value: '0x' + (10n ** 17n).toString(16) }]);
  await expectSynced(page, 'deposit');
  await expect(page.locator('.asset__bal b').first()).toHaveText('1.1 ETH');

  // USD total, the order Assets before Withdrawals, the hide-amounts switch, and the wallet menu.
  const total = page.locator('.vsum').getByTestId('usd-total');
  await expect(total).toContainText('$1,650.00');
  const headings = await page.locator('h2.h-sec').allInnerTexts();
  expect(headings.indexOf('Assets')).toBeLessThan(headings.indexOf('Withdrawals'));
  for (const b of await page.getByTestId('event-toast').getByRole('button', { name: 'Dismiss' }).all()) await b.click().catch(() => undefined);
  await page.screenshot({ path: 'test-results/live-overview.png', fullPage: true });
  await page.getByTestId('wallet-chip').click();
  const menu = page.getByTestId('wallet-menu');
  await expect(menu).toContainText('$1,650.00', { timeout: 15_000 });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await menu.getByRole('button', { name: /^Copy address/ }).click();
  await expect(menu.getByText('Copied')).toBeVisible();
  expect((await page.evaluate(() => navigator.clipboard.readText())).toLowerCase()).toBe(payer.toLowerCase());
  await page.screenshot({ path: 'test-results/live-wallet-menu.png' });
  await menu.getByRole('button', { name: 'Hide amounts' }).click();
  await expect(menu.getByTestId('usd-total')).toContainText('******');
  await expect(total).toContainText('******');
  await expect(page.locator('.asset__bal').first()).not.toContainText(/\d/);
  await expect(page.getByTestId('activity')).not.toContainText(/\d ETH/);
  await page.screenshot({ path: 'test-results/live-hidden.png' });
  await menu.getByRole('link', { name: 'View all assets' }).click();
  await expect(menu).toBeHidden();
  await total.getByRole('button', { name: 'Show amounts' }).click();
  await expect(total).toContainText('$1,650.00');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/live-overview-mobile.png' });
  await page.setViewportSize({ width: 1280, height: 900 });

  // UF-08 + UF-10: request 0.25 ETH, then cancel it with the Q-Key. Client navigation keeps the unlocked seed.
  const withdraw = async (amount: string) => {
    await page.locator('#wTo').fill(vault);
    await page.locator('#wAmt').fill(amount);
    await page.getByRole('button', { name: 'Review and authorize' }).click();
    await expect(page.getByText('This address is the vault itself or the empty address.')).toBeVisible();
    await page.locator('#wTo').fill(dest);
    if (amount === '0.25') {
      for (const vp of [{ name: 'mobile', width: 390, height: 844 }, { name: 'desktop', width: 1280, height: 900 }]) {
        await page.setViewportSize(vp);
        for (const id of ['wAsset', 'wDelay']) {
          await page.locator(`#${id}`).click();
          const list = page.locator(`#${id}-list`);
          await expect(list).toBeInViewport({ ratio: 1 });
          await list.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished))); // colors are half transparent until then
          expect((await new AxeBuilder({ page }).include('.sel.is-open').analyze()).violations).toEqual([]);
          await page.screenshot({ path: `test-results/live-select-${id}-${vp.name}.png` });
          await page.keyboard.press('Escape');
          await expect(list).toHaveCount(0);
        }
      }
    }
    await page.getByRole('button', { name: 'Review and authorize' }).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByText(/One-time key \d+ of 1,024/)).toBeVisible({ timeout: 30_000 });
    await roomyButtons(page, 'authorize dialog');
    await dlg.getByRole('button', { name: 'Authorize with Q-Key' }).click();
    await expect(page.getByTestId('toast')).toContainText('confirmed', { timeout: 60_000 });
  };
  await page.getByRole('link', { name: 'Withdrawals', exact: true }).click();
  await page.waitForURL(/\/withdrawals$/);
  await roomyButtons(page, 'withdrawals');
  await withdraw('0.25');
  const toast = (kind: string) => page.locator(`[data-testid="event-toast"][data-kind="${kind}"]`).first();
  await expect(toast('request')).toContainText(/Withdrawal requested #1.*0\.25 ETH to/, { timeout: 10_000 });
  await expect(page.getByTestId('req-1')).toContainText('Pending', { timeout: 30_000 });
  await roomyButtons(page, 'withdrawals: pending');
  await page.getByTestId('req-1').getByRole('button', { name: 'Cancel with Q-Key' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Cancel with Q-Key' }).click();
  await expect(page.getByTestId('toast')).toContainText('Cancel W-01: confirmed', { timeout: 60_000 });
  await expect(toast('cancel')).toContainText('0.25 ETH stays in the vault', { timeout: 10_000 });
  await expect(page.getByTestId('req-1')).toContainText('Cancelled', { timeout: 30_000 });

  // UF-13: request 0.1 ETH, let the 1-hour Drip pass on anvil, execute from the wallet.
  await page.getByTestId('toast').getByRole('button', { name: 'Dismiss' }).click();
  await withdraw('0.1');
  // UF-12: a Timekeeper without the Q-Key picks 2 hours from its own wallet; the ready time moves by exactly that.
  const tkCtx = await browser.newContext();
  const tk = await tkCtx.newPage();
  await injectWallet(tk, timekeeper);
  await tk.goto(`/app/v/31337/${vault}/withdrawals`);
  await tk.waitForLoadState('networkidle');
  await tk.getByTestId('connect-wallet').click();
  await tk.getByRole('button', { name: 'Browser wallet' }).first().click();
  await tk.getByTestId('req-2').getByRole('link', { name: 'All actions' }).click();
  await roomyButtons(tk, 'request detail');
  await tk.getByTestId('req-2').getByLabel('Extend by').click();
  await tk.getByRole('option', { name: '2 hours' }).click();
  await tk.setViewportSize({ width: 390, height: 844 });
  await tk.getByTestId('req-2').screenshot({ path: 'test-results/live-extend-mobile.png' });
  await tk.getByTestId('req-2').getByRole('button', { name: 'Extend delay by 2 hours' }).click();
  await expect(tk.getByTestId('req-2').getByText('Your Timekeeper pushed the ready time later.')).toBeVisible({ timeout: 60_000 });
  await tkCtx.close();
  await rpc('evm_increaseTime', [3700]);
  await rpc('evm_mine');
  await expect(page.getByTestId('req-2')).toContainText('Extended', { timeout: 30_000 });
  await expect(page.getByTestId('req-2')).toContainText(/01:5\d:\d\d/, { timeout: 30_000 });
  await expect(page.getByTestId('req-2').getByRole('button', { name: 'Execute withdrawal' })).toHaveCount(0);
  await rpc('evm_increaseTime', [7200]);
  await rpc('evm_mine');
  await expect(page.getByTestId('req-2')).toContainText('Ready to execute', { timeout: 30_000 });
  await roomyButtons(page, 'withdrawals: ready');
  await page.getByTestId('req-2').getByRole('button', { name: 'Execute withdrawal' }).click();
  await expect(page.getByTestId('req-2')).toContainText('Executed', { timeout: 60_000 });
  // Closed requests are rows with a status badge; time and link need the event, which arrives with the toast.
  const history = page.getByTestId('history');
  await expect(history.getByTestId('req-2').locator('time')).toBeVisible({ timeout: 30_000 });
  await expect(history.getByTestId('req-1').getByRole('link', { name: 'Withdrawal #1' })).toHaveAttribute('href', /withdrawals\/1$/);
  expect((await new AxeBuilder({ page }).include('[data-testid="history"]').analyze()).violations).toEqual([]);
  await history.screenshot({ path: 'test-results/live-history-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await history.screenshot({ path: 'test-results/live-history-mobile.png' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toast('execute')).toContainText(/Withdrawal executed #2.*0\.1 ETH sent to/, { timeout: 10_000 });
  const destBal = BigInt(await rpc<string>('eth_getBalance', [dest, 'latest']));
  expect(destBal).toBeGreaterThan(10000n * 10n ** 18n); // anvil default 10,000 ETH + 0.1

  // UF-17: Emergency Spill sends the rest to the backup address.
  const before = BigInt(await rpc<string>('eth_getBalance', [backup, 'latest']));
  await page.getByRole('link', { name: 'Security', exact: true }).click();
  await page.waitForURL(/\/security$/);
  await roomyButtons(page, 'security');
  await page.getByRole('button', { name: 'Emergency Spill…' }).click();
  await roomyButtons(page, 'Spill dialog');
  await page.locator('dialog[open]').getByRole('button', { name: 'Authorize and spill' }).click();
  await expect(page.getByTestId('toast')).toContainText('Emergency Spill: confirmed', { timeout: 60_000 });
  const after = BigInt(await rpc<string>('eth_getBalance', [backup, 'latest']));
  expect(after - before).toBe(10n ** 18n); // 1 + 0.1 − 0.1 executed
  await expect(toast('spill')).toBeVisible({ timeout: 10_000 });
  expect(BigInt(await rpc<string>('eth_getBalance', [vault, 'latest']))).toBe(0n);

  // Three Q-Key leaves used (request, cancel, request) plus Spill.
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByText('1,020 of 1,024')).toBeVisible({ timeout: 30_000 });
  await roomyButtons(page, 'overview');

  // Recent activity: everything from this session, straight from the chain, in compact rows.
  const feed = page.getByTestId('activity');
  for (const b of await page.getByTestId('event-toast').getByRole('button', { name: 'Dismiss' }).all()) await b.click().catch(() => undefined);
  await expect(feed.getByText('Emergency Spill', { exact: true })).toBeVisible({ timeout: 15_000 });
  await feed.getByRole('button', { name: /^Show \d+ more$/ }).click();
  const executed = feed.locator('.feed__row').filter({ hasText: 'Withdrawal executed #2' });
  await expect(executed).toContainText('−0.1 ETH');
  await expect(feed.locator('.feed__row').filter({ hasText: 'Deposit received' }).first()).toContainText('+0.1 ETH');
  for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    for (const h of await feed.locator('.feed__row').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeLessThan(vp.name === 'mobile' ? 112 : 80);
    expect(await feed.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await feed.screenshot({ path: `test-results/live-activity-${vp.name}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  await total.getByRole('button', { name: 'Hide amounts' }).click();
  await page.reload(); // the choice survives a reload
  await expect(total).toContainText('******', { timeout: 30_000 });

  // UF-06: restore the Q-Key backup on a new device whose wallet is the cancel-only address.
  const ctx = await browser.newContext({ acceptDownloads: true });
  const p2 = await ctx.newPage();
  await injectWallet(p2, cancelOnly);
  await p2.goto('/app/restore');
  await p2.waitForLoadState('networkidle');
  await p2.locator('#rf').setInputFiles(file);
  await roomyButtons(p2, 'restore');
  await p2.locator('#rp').fill(PASS);
  await p2.getByRole('button', { name: 'Restore Q-Key' }).click();
  await expect(p2.getByTestId('vault-matches')).toContainText(backup, { timeout: 180_000, ignoreCase: true });
  await roomyButtons(p2, 'restore: vault found');
  await p2.getByRole('button', { name: 'This is my vault' }).click();
  await expect(p2.getByRole('heading', { name: 'Q-Key restored' })).toBeVisible({ timeout: 180_000 });
  await roomyButtons(p2, 'restore: done');
  await p2.getByRole('link', { name: 'Open vault' }).click();
  await p2.waitForURL(new RegExp(`/app/v/31337/${vault}/overview`));
  await expect(p2.getByText('1,020 of 1,024')).toBeVisible({ timeout: 30_000 });
  await expect(p2.getByText('Q-Key unlocked in this tab.')).toBeVisible();

  // UF-14: queue a backup address change from the restored device (DR-06: the next leaf skips past every used one).
  await p2.getByTestId('connect-wallet').click();
  await p2.getByRole('button', { name: 'Browser wallet' }).first().click();
  await p2.getByRole('link', { name: 'Security', exact: true }).click();
  await p2.waitForURL(/\/security$/);
  await p2.locator('#cv').fill(dest);
  await p2.getByRole('button', { name: 'Review change' }).click();
  const dlg2 = p2.locator('dialog[open]');
  await expect(dlg2.getByText(/One-time key (\d+) of 1,024/)).toBeVisible({ timeout: 30_000 });
  const leafText = await dlg2.getByText(/One-time key (\d+) of 1,024/).innerText();
  expect(Number(leafText.match(/(\d+) of/)![1])).toBeGreaterThan(4 + 16);
  await dlg2.getByRole('button', { name: 'Authorize with Q-Key' }).click();
  await expect(p2.getByTestId('toast')).toContainText('Change queued: Backup address: confirmed', { timeout: 60_000 });
  await expect(p2.getByText(/until it applies/)).toBeVisible({ timeout: 30_000 });

  // UF-15 + AC-30: the cancel-only wallet cancels the pending change without the Q-Key.
  await roomyButtons(p2, 'security: pending change');
  await p2.getByRole('button', { name: 'Cancel from cancel-only address' }).click();
  await expect(p2.getByText('No pending changes.')).toBeVisible({ timeout: 60_000 });

  // UF-16: create and back up a new Q-Key, then queue the root change with the current one.
  await p2.getByRole('button', { name: 'Rotate Q-Key root' }).click();
  await p2.getByRole('button', { name: 'Create Q-Key' }).click();
  const next = await backUpQKey(p2, 'Download new Q-Key backup');
  const rot = p2.locator('dialog[open]');
  await expect(rot.getByText('Until it applies, the current Q-Key keeps authorizing vault actions.')).toBeVisible({ timeout: 30_000 });
  await rot.getByRole('button', { name: 'Authorize with Q-Key' }).click();
  await expect(p2.getByTestId('toast')).toContainText('Change queued: Q-Key root: confirmed', { timeout: 60_000 });
  await expect(p2.getByTestId('rotate')).toContainText('New Q-Key queued.', { timeout: 30_000 });
  await expect(p2.getByTestId('rotate')).not.toContainText('not on this device');
  await p2.getByTestId('rotate').screenshot({ path: 'test-results/live-rotate.png' });

  // Another device cannot use the new backup yet, and is told when it can.
  const restoreOn = async (path: string, pass: string) => {
    const c = await browser.newContext();
    const pg = await c.newPage();
    await pg.goto('/app/restore');
    await pg.waitForLoadState('networkidle');
    await pg.locator('#rf').setInputFiles(path);
    await pg.locator('#rp').fill(pass);
    await pg.getByRole('button', { name: 'Restore Q-Key' }).click();
    return { c, pg };
  };
  const early = await restoreOn(next.file, next.pass);
  await expect(early.pg.getByText(/This is the new Q-Key of vault .* becomes active on/)).toBeVisible({ timeout: 180_000 });
  await early.c.close();

  // UF-20: a token outside the registry is suggested; no indexer runs here, so its Transfer event is mocked.
  const artifact = JSON.parse(readFileSync('../../contracts/out/Tokens.sol/MockERC20.json', 'utf8')) as { bytecode: { object: Hex } };
  const deployTx = await rpc<string>('eth_sendTransaction', [{ from: payer, data: artifact.bytecode.object + encodeAbiParameters([{ type: 'string' }], ['TEST']).slice(2) }]);
  const receipt = () => rpc<{ contractAddress: Hex } | null>('eth_getTransactionReceipt', [deployTx]);
  await expect.poll(receipt).not.toBeNull(); // anvil mines on an interval
  const token = (await receipt())!.contractAddress;
  await rpc('eth_sendTransaction', [{ from: payer, to: token, data: encodeFunctionData({ abi: parseAbi(['function mint(address to, uint256 v)']), args: [vault as Hex, 5n * 10n ** 18n] }) }]);
  await p2.route('**/api/v1/vaults/**/activity**', (r) =>
    r.fulfill({
      json: { data: [{ kind: 'deposit', event: 'Transfer', contract: token, blockNumber: 1, blockTime: new Date(0).toISOString(), txHash: pad('0x1'), logIndex: 0, args: { from: payer, to: vault, value: '5000000000000000000' } }], meta: {} },
    }),
  );

  // Seven days later the new root is active without any transaction (DR-21); the new Q-Key takes over.
  await rpc('evm_increaseTime', [7 * 86400 + 60]);
  await rpc('evm_mine');
  // Slow RPC: the mascot loader fills the page body until the vault has been read.
  let slow = true;
  await p2.route(cfg().rpc + '/**', async (r) => {
    if (slow) await new Promise((f) => setTimeout(f, 2500));
    await r.continue();
  });
  await p2.reload();
  await expect(p2.getByTestId('loader').first()).toContainText('Opening your vault');
  await p2.waitForTimeout(600);
  await p2.screenshot({ path: 'test-results/live-loader-desktop.png' });
  await p2.setViewportSize({ width: 390, height: 844 });
  await p2.screenshot({ path: 'test-results/live-loader-mobile.png' });
  await p2.setViewportSize({ width: 1280, height: 900 });
  slow = false;
  await p2.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(p2.getByText('1,024 of 1,024')).toBeVisible({ timeout: 60_000 });
  await p2.locator('#unlockPass').fill(PASS);
  await p2.getByRole('button', { name: 'Unlock Q-Key' }).click();
  await expect(p2.getByText('That passphrase did not unlock this Q-Key.')).toBeVisible({ timeout: 30_000 });
  await p2.locator('#unlockPass').fill(next.pass);
  await p2.getByRole('button', { name: 'Unlock Q-Key' }).click();
  await expect(p2.getByText('Q-Key unlocked in this tab.')).toBeVisible({ timeout: 60_000 });
  const suggestion = p2.getByTestId('spill-suggestions');
  await expect(suggestion).toContainText('5 TEST', { timeout: 30_000 });
  await suggestion.screenshot({ path: 'test-results/live-suggestion.png' });
  await roomyButtons(p2, 'overview: suggestion');
  await suggestion.getByRole('button', { name: 'Add to Spill' }).click();
  await p2.locator('dialog[open]').getByRole('button', { name: 'Authorize with Q-Key' }).click();
  await expect(p2.getByTestId('toast')).toContainText('Asset added: TEST: confirmed', { timeout: 60_000 });
  await expect(suggestion).toHaveCount(0, { timeout: 30_000 });
  await expect(p2.getByText('1,023 of 1,024')).toBeVisible({ timeout: 30_000 });

  // UF-19: the amount rule is sent in base units; the API is mocked because this setup has no database.
  let posted: { rules?: unknown } = {};
  await p2.route('**/api/v1/subscriptions', (r) => {
    posted = r.request().postDataJSON();
    return r.fulfill({ status: 503, json: { error: { code: 'unavailable', message: 'Test stop.' } } });
  });
  await p2.getByRole('link', { name: 'Security', exact: true }).click();
  await p2.waitForURL(/\/security$/);
  const nt = p2.getByTestId('notifications');
  await nt.getByText('Requests above an amount').click();
  // The dropdown works from the keyboard and offers both assets.
  const pick = nt.getByLabel('Asset');
  await pick.focus();
  await p2.keyboard.press('ArrowDown');
  await expect(p2.getByRole('option')).toHaveCount(2);
  await p2.screenshot({ path: 'test-results/live-select.png' });
  await p2.keyboard.press('End');
  await p2.keyboard.press('Escape');
  await expect(p2.getByRole('listbox')).toHaveCount(0);
  await expect(pick).toContainText('ETH');
  await p2.keyboard.press('t');
  await p2.keyboard.press('Enter');
  await expect(pick).toContainText('TEST');
  await pick.click();
  await p2.getByRole('option', { name: 'ETH' }).click();
  await expect(pick).toContainText('ETH');
  await nt.getByLabel('Notify above').fill('0.5');
  await nt.screenshot({ path: 'test-results/live-rules.png' });
  await nt.getByRole('button', { name: /Telegram/ }).first().click();
  await expect.poll(() => posted.rules).toMatchObject({ amountAbove: { '0x0000000000000000000000000000000000000000': '500000000000000000' } });
  await roomyButtons(p2, 'notifications: rules');
  await p2.unroute('**/api/v1/subscriptions');
  await p2.route('**/api/v1/subscriptions', (r) =>
    r.fulfill({ status: 201, json: { data: { id: 'x', startLink: 'https://t.me/x?start=x', startGroupLink: 'https://t.me/x?startgroup=x', startLinkExpiresAt: new Date(Date.now() + 9e8).toISOString(), managementToken: 'x' } } }),
  );
  await nt.getByRole('button', { name: 'Connect Telegram' }).click();
  await expect(nt.getByRole('link', { name: 'Add to a Telegram group' })).toBeVisible();
  await roomyButtons(p2, 'notifications: links');

  // UF-06 after a rotation: VaultCreated only knows the first root, so the vault is found through its root change.
  // Someone else creates a vault that names the same root with their own backup address: both are shown with their
  // settings, nothing is stored before the user chooses, and only the chosen vault is opened.
  const q = parseAbi(['function createVault(bytes32,bytes32,address,address,uint64,address[]) returns (address)']);
  const { root, pubSeed } = await p2.evaluate(async (v) => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const o = indexedDB.open('qeep-live'); o.onsuccess = () => ok(o.result); o.onerror = () => no(o.error); });
    const all = await new Promise<{ root: Hex; pubSeed: Hex; keyEpoch: string; vaults: string[] }[]>((ok) => { const g = db.transaction('qkeys').objectStore('qkeys').getAll(); g.onsuccess = () => ok(g.result); });
    db.close();
    return all.find((k) => k.keyEpoch === '1' && k.vaults.some((x) => x.toLowerCase() === v))!;
  }, vault);
  const [stranger, theirBackup] = [accounts[8], accounts[9]];
  const decoyTx = await rpc<string>('eth_sendTransaction', [{ from: stranger, to: cfg().factory, data: encodeFunctionData({ abi: q, functionName: 'createVault', args: [root, pubSeed, theirBackup as Hex, pad('0x0', { size: 20 }), 3600n, []] }) }]);
  await expect.poll(async () => (await rpc<{ status: string } | null>('eth_getTransactionReceipt', [decoyTx]))?.status).toBe('0x1');
  const late = await restoreOn(next.file, next.pass);
  const matches = late.pg.getByTestId('vault-matches');
  await expect(matches).toContainText('2 vaults name this Q-Key.', { timeout: 180_000 });
  await expect(matches).toContainText(theirBackup, { ignoreCase: true });
  const mine = late.pg.getByTestId(`match-${vault}`);
  await expect(mine).not.toContainText(theirBackup, { ignoreCase: true });
  expect((await new AxeBuilder({ page: late.pg }).include('[data-testid="vault-matches"]').analyze()).violations).toEqual([]);
  await late.pg.screenshot({ path: 'test-results/live-restore-choose.png', fullPage: true });
  await late.pg.setViewportSize({ width: 390, height: 844 });
  expect(await late.pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await late.pg.screenshot({ path: 'test-results/live-restore-choose-mobile.png', fullPage: true });
  await mine.getByRole('button', { name: 'This is my vault' }).click();
  await expect(late.pg.getByRole('heading', { name: 'Q-Key restored' })).toBeVisible({ timeout: 60_000 });
  await expect(late.pg.getByRole('link', { name: 'Open vault' })).toHaveAttribute('href', new RegExp(vault));
  await late.c.close();
  await ctx.close();
});
