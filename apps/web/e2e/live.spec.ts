import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * Live app end-to-end on local anvil (AC-26, AC-30, UF-04, UF-05, UF-07, UF-08, UF-10, UF-13, UF-17).
 * Run with `pnpm test:e2e:live` (playwright.live.config.ts starts anvil, deploys the factory, and runs next dev).
 *
 * The "wallet" is a minimal EIP-1193 provider injected into the page that forwards every call to anvil and uses
 * anvil's unlocked test account, so no private key exists anywhere in the test. The Q-Key is real: generated,
 * backed up, encrypted, and used for WOTS+ signatures in the browser.
 */
const cfg = () => JSON.parse(readFileSync('test-results/live-e2e.json', 'utf8')) as { rpc: string; factory: string };

async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(cfg().rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = (await res.json()) as { result: T; error?: { message: string } };
  if (j.error) throw new Error(j.error.message);
  return j.result;
}

async function injectWallet(page: Page, account: string) {
  await page.addInitScript(
    ({ rpcUrl, account }) => {
      let id = 0;
      const send = async (method: string, params: unknown[] = []) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
        if (method === 'eth_chainId') return '0x7a69';
        if (method === 'net_version') return '31337';
        if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
        if (method === 'wallet_requestPermissions' || method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
        const res = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
        const j = await res.json();
        if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
        return j.result;
      };
      const listeners: Record<string, ((...a: unknown[]) => void)[]> = {};
      (window as unknown as { ethereum: unknown }).ethereum = {
        isMetaMask: false,
        request: ({ method, params }: { method: string; params?: unknown[] }) => send(method, params ?? []),
        on: (ev: string, fn: (...a: unknown[]) => void) => ((listeners[ev] ??= []).push(fn), undefined),
        removeListener: (ev: string, fn: (...a: unknown[]) => void) => {
          listeners[ev] = (listeners[ev] ?? []).filter((f) => f !== fn);
        },
      };
    },
    { rpcUrl: cfg().rpc, account },
  );
}

let PASS = '';

test('create a vault, deposit, request, cancel, execute, spill, then restore on a new device', async ({ page, browser }) => {
  test.setTimeout(420_000);
  const accounts = await rpc<string[]>('eth_accounts');
  const [, payer, backup, cancelOnly, dest] = accounts;
  await injectWallet(page, payer);

  // UF-04: setup
  await page.goto('/app');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'QEEP app' })).toBeVisible();
  await expect(page.getByText('No vaults on this device.')).toBeVisible();
  await page.getByRole('link', { name: 'Create a vault' }).first().click();
  await page.waitForURL(/\/app\/setup/);
  await page.waitForLoadState('networkidle');
  // Retry until hydration has attached the handler (next dev compiles on first request).
  await expect(async () => {
    await page.getByRole('button', { name: 'Create Q-Key' }).click({ timeout: 2000 });
    await expect(page.getByText(/Deriving 1,024|Building the Merkle tree|Root ready/)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 120_000 });
  await expect(page.getByText('Root ready.')).toBeVisible({ timeout: 180_000 });
  await page.getByRole('button', { name: 'Continue to backup' }).click();
  // Generated passphrase (default): 7 words, saved by the user before the backup can be downloaded.
  const words = await page.getByTestId('generated-passphrase').locator('li').allInnerTexts();
  PASS = words.map((w) => w.trim()).join(' ');
  expect(words).toHaveLength(7);
  await expect(page.getByRole('button', { name: 'Download Q-Key backup' })).toBeDisabled();
  await page.getByText('I saved this passphrase in a safe place').click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Q-Key backup' }).click();
  const file = await (await dl).path();
  await page.locator('#bf').setInputFiles(file);
  await page.locator('#pp3').fill(PASS);
  await page.getByRole('button', { name: 'Confirm backup' }).click();
  await page.getByText('1 hour', { exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('#ba').fill(backup);
  await page.locator('#ca').fill(cancelOnly);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Review' }).click();
  await page.getByTestId('connect-wallet').click();
  await page.getByRole('button', { name: 'Browser wallet' }).first().click();
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.waitForURL(/\/app\/v\/31337\/0x[0-9a-f]{40}\/overview/, { timeout: 60_000 });
  const vault = page.url().match(/0x[0-9a-f]{40}/)![0];
  await expect(page.getByText('Locked. Nothing is waiting to leave.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('1,024 of 1,024')).toBeVisible();

  // UF-05: a reload wipes the unlocked seed; the passphrase unlocks it again.
  await page.reload();
  await expect(page.getByTestId('unlock-panel')).toBeVisible({ timeout: 30_000 });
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

  // UF-07: deposit 1 ETH from the wallet.
  await page.getByRole('link', { name: 'Deposit', exact: true }).first().click();
  await page.waitForURL(/\/deposit$/);
  await page.locator('#depAmt').fill('1');
  await page.getByRole('button', { name: 'Deposit ETH' }).click();
  await expect(page.locator('.asset__bal b').first()).toHaveText('1 ETH', { timeout: 30_000 });
  // The deposit alert is read from the chain (no indexer runs here) and appears together with the balance.
  const depositToast = page.getByTestId('deposit-toast');
  await expect(depositToast).toContainText('1 ETH from', { timeout: 3_000 });
  await expect(page.getByTestId('alerts-bell')).toHaveAccessibleName('Notifications, 1 unread');
  await depositToast.getByRole('button', { name: 'Dismiss' }).click();

  // UF-08 + UF-10: request 0.25 ETH, then cancel it with the Q-Key. Client navigation keeps the unlocked seed.
  const withdraw = async (amount: string) => {
    await page.locator('#wTo').fill(dest);
    await page.locator('#wAmt').fill(amount);
    await page.getByRole('button', { name: 'Review and authorize' }).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByText(/One-time key \d+ of 1,024/)).toBeVisible({ timeout: 30_000 });
    await dlg.getByRole('button', { name: 'Authorize with Q-Key' }).click();
    await expect(page.getByTestId('toast')).toContainText('confirmed', { timeout: 60_000 });
  };
  await page.getByRole('link', { name: 'Withdrawals', exact: true }).click();
  await page.waitForURL(/\/withdrawals$/);
  await withdraw('0.25');
  await expect(page.getByTestId('req-1')).toContainText('Pending', { timeout: 30_000 });
  await page.getByTestId('req-1').getByRole('button', { name: 'Cancel with Q-Key' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Cancel with Q-Key' }).click();
  await expect(page.getByTestId('toast')).toContainText('Cancel W-01: confirmed', { timeout: 60_000 });
  await expect(page.getByTestId('req-1')).toContainText('Cancelled', { timeout: 30_000 });

  // UF-13: request 0.1 ETH, let the 1-hour Drip pass on anvil, execute from the wallet.
  await page.getByTestId('toast').getByRole('button', { name: 'Dismiss' }).click();
  await withdraw('0.1');
  await rpc('evm_increaseTime', [3700]);
  await rpc('evm_mine');
  await expect(page.getByTestId('req-2')).toContainText('Ready to execute', { timeout: 30_000 });
  await page.getByTestId('req-2').getByRole('button', { name: 'Execute withdrawal' }).click();
  await expect(page.getByTestId('req-2')).toContainText('Executed', { timeout: 60_000 });
  const destBal = BigInt(await rpc<string>('eth_getBalance', [dest, 'latest']));
  expect(destBal).toBeGreaterThan(10000n * 10n ** 18n); // anvil default 10,000 ETH + 0.1

  // UF-17: Emergency Spill sends the rest to the backup address.
  const before = BigInt(await rpc<string>('eth_getBalance', [backup, 'latest']));
  await page.getByRole('link', { name: 'Security', exact: true }).click();
  await page.waitForURL(/\/security$/);
  await page.getByRole('button', { name: 'Emergency Spill…' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Authorize and spill' }).click();
  await expect(page.getByTestId('toast')).toContainText('Emergency Spill: confirmed', { timeout: 60_000 });
  const after = BigInt(await rpc<string>('eth_getBalance', [backup, 'latest']));
  expect(after - before).toBe(9n * 10n ** 17n); // 1 − 0.1 executed
  expect(BigInt(await rpc<string>('eth_getBalance', [vault, 'latest']))).toBe(0n);

  // Three Q-Key leaves used (request, cancel, request) plus Spill.
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByText('1,020 of 1,024')).toBeVisible({ timeout: 30_000 });

  // UF-06: restore the Q-Key backup on a new device whose wallet is the cancel-only address.
  const ctx = await browser.newContext({ acceptDownloads: true });
  const p2 = await ctx.newPage();
  await injectWallet(p2, cancelOnly);
  await p2.goto('/app/restore');
  await p2.waitForLoadState('networkidle');
  await p2.locator('#rf').setInputFiles(file);
  await p2.locator('#rp').fill(PASS);
  await p2.getByRole('button', { name: 'Restore Q-Key' }).click();
  await expect(p2.getByRole('heading', { name: 'Q-Key restored' })).toBeVisible({ timeout: 180_000 });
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
  await p2.getByRole('button', { name: 'Cancel from cancel-only address' }).click();
  await expect(p2.getByText('No pending changes.')).toBeVisible({ timeout: 60_000 });
  await ctx.close();
});
