import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * Wallet connection UI (WalletBar) on the live app, run by playwright.live.config.ts (anvil + next dev, local only).
 * Three mock wallets announce themselves through EIP-6963; "Alpha" also owns window.ethereum, so the generic
 * injected entry must not appear twice. "Fixed" mimics a wallet with a fixed chain list (it cannot switch to or
 * add chain 31337), like Phantom or TronLink with custom EVM chains. No private key exists in this test: Alpha
 * forwards RPC calls to anvil's unlocked account.
 */
const cfg = () => JSON.parse(readFileSync('test-results/live-e2e.json', 'utf8')) as { rpc: string };
const ICON = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#4b6"/></svg>').toString('base64');

async function mockWallets(page: Page) {
  await page.addInitScript(
    ({ rpcUrl, icon }) => {
      type Ctl = { chainId: string; rejectNext: boolean; delayMs: number; canSwitch: boolean; account: string | null };
      const ctl: Record<string, Ctl> = {
        alpha: { chainId: '0x7a69', rejectNext: false, delayMs: 0, canSwitch: true, account: null },
        fixed: { chainId: '0x1', rejectNext: false, delayMs: 0, canSwitch: false, account: null },
      };
      (window as unknown as { __wallets: typeof ctl }).__wallets = ctl;
      const make = (key: string) => {
        const listeners: Record<string, ((...a: unknown[]) => void)[]> = {};
        const emit = (ev: string, v: unknown) => (listeners[ev] ?? []).forEach((f) => f(v));
        (window as unknown as Record<string, unknown>)['__emit_' + key] = emit;
        let id = 0;
        const p = {
          request: async ({ method, params }: { method: string; params?: unknown[] }) => {
            const c = ctl[key];
            if (method === 'eth_requestAccounts') {
              if (c.delayMs) await new Promise((r) => setTimeout(r, c.delayMs));
              if (c.rejectNext) {
                c.rejectNext = false;
                throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
              }
              if (!c.account) {
                const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'eth_accounts', params: [] }) });
                c.account = (await r.json()).result[1];
              }
              return [c.account];
            }
            if (method === 'eth_accounts') return c.account ? [c.account] : [];
            if (method === 'eth_chainId') return c.chainId;
            if (method === 'wallet_requestPermissions' || method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
            if (method === 'wallet_revokePermissions') return null;
            if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') {
              if (!c.canSwitch) throw Object.assign(new Error('Unrecognized chain ID.'), { code: 4902 });
              if (c.rejectNext) {
                c.rejectNext = false;
                throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
              }
              c.chainId = (params?.[0] as { chainId: string }).chainId;
              emit('chainChanged', c.chainId);
              return null;
            }
            const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: params ?? [] }) });
            const j = await r.json();
            if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code });
            return j.result;
          },
          on: (ev: string, fn: (...a: unknown[]) => void) => void (listeners[ev] ??= []).push(fn),
          removeListener: (ev: string, fn: (...a: unknown[]) => void) => void (listeners[ev] = (listeners[ev] ?? []).filter((f) => f !== fn)),
        };
        return p;
      };
      const alpha = make('alpha');
      const fixed = make('fixed');
      (window as unknown as { ethereum: unknown }).ethereum = alpha;
      const announce = () => {
        for (const [p, name, rdns] of [
          [alpha, 'Alpha Wallet', 'test.alpha'],
          [fixed, 'Fixed Chain Wallet', 'test.fixed'],
        ] as const)
          window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: rdns, name, icon, rdns }, provider: p }) }));
      };
      window.addEventListener('eip6963:requestProvider', announce);
      announce();
    },
    { rpcUrl: cfg().rpc, icon: ICON },
  );
}

const ctl = (page: Page, key: string, patch: Record<string, unknown>) =>
  page.evaluate(([k, p]) => Object.assign((window as unknown as { __wallets: Record<string, object> }).__wallets[k as string], p), [key, patch] as const);

async function openPicker(page: Page) {
  await expect(async () => {
    await page.getByTestId('connect-wallet').click({ timeout: 2000 });
    await expect(page.getByRole('dialog', { name: 'Connect a wallet' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`wallet picker states on ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await mockWallets(page);
    await page.goto('/app');
    await page.waitForLoadState('networkidle');

    // Disconnected: one Connect wallet button at the top right, no wallet rows on the page.
    const bar = page.getByTestId('wallet-bar');
    await expect(bar.getByRole('button')).toHaveCount(1);
    await expect(bar.getByRole('button')).toHaveText('Connect wallet');
    if (vp.name === 'mobile') {
      // Phone / PWA: wordmark + wallet in .apptop, menu in the bottom tab bar, no sidebar.
      await expect(page.locator('.side')).toBeHidden();
      const tabs = page.locator('nav.tabbar');
      await expect(tabs).toBeVisible();
      await expect(tabs.getByRole('link')).toHaveText(['Vaults', 'Create', 'Restore']);
      const top = (await page.locator('.live-top').boundingBox())!;
      const btn = (await page.getByTestId('connect-wallet').boundingBox())!;
      expect(btn.x + btn.width).toBeGreaterThan(top.x + top.width - 24); // right-aligned
    } else {
      await expect(page.locator('.side')).toBeVisible();
      await expect(page.locator('nav.tabbar')).toBeHidden();
      await expect(page.getByTestId('side-network')).toContainText(/Robinhood Chain testnet|Local anvil/);
    }
    await expect(page.getByText('Back to website', { exact: true })).toHaveCount(0); // the wordmark leads to the website
    await page.screenshot({ path: `test-results/wallet-disconnected-${vp.name}.png` });

    // Picker: detected wallets with names and icons, no duplicate generic entry, the helper line.
    await openPicker(page);
    const dlg = page.getByRole('dialog', { name: 'Connect a wallet' });
    await expect(dlg.getByText('Your wallet pays gas and sends transactions. Manage your Q-Key in QEEP.')).toBeVisible();
    await expect(dlg.locator('.wpick__opt')).toHaveCount(2);
    await expect(dlg.getByRole('button', { name: /Alpha Wallet/ })).toBeVisible();
    await expect(dlg.getByRole('button', { name: /Fixed Chain Wallet/ })).toBeVisible();
    await expect(dlg.getByRole('button', { name: /Browser wallet/ })).toHaveCount(0);
    await expect(dlg.locator('.wpick__i img').first()).toHaveAttribute('src', /^data:image\/svg\+xml/);
    await dlg.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const box = (await dlg.boundingBox())!;
    if (vp.name === 'mobile') {
      expect(Math.round(box.y + box.height)).toBe(vp.height); // bottom sheet
      expect(Math.round(box.width)).toBe(vp.width);
    } else {
      expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThan(2); // centered
      expect(Math.abs(box.y + box.height / 2 - vp.height / 2)).toBeLessThan(2);
    }
    await page.screenshot({ path: `test-results/wallet-picker-${vp.name}.png` });

    // Keyboard: Escape closes and focus returns to the trigger.
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(page.getByTestId('connect-wallet')).toBeFocused();

    // Unsupported chain: the wallet connects, cannot switch, is disconnected again with a reason.
    await openPicker(page);
    await dlg.getByRole('button', { name: /Fixed Chain Wallet/ }).click();
    await expect(dlg.getByRole('alert')).toHaveText(/Fixed Chain Wallet cannot use (Robinhood Chain testnet|Local anvil)\. Choose another wallet\./);
    await expect(page.getByTestId('connect-wallet')).toBeVisible();

    // Rejected: the user declines in the wallet.
    await ctl(page, 'alpha', { rejectNext: true });
    await dlg.getByRole('button', { name: /Alpha Wallet/ }).click();
    await expect(dlg.getByRole('alert')).toHaveText('You rejected the connection in your wallet.');

    // Connecting: the row shows that the wallet is waiting.
    await ctl(page, 'alpha', { delayMs: 1500 });
    await dlg.getByRole('button', { name: /Alpha Wallet/ }).click();
    await expect(dlg.getByText('Waiting for your wallet…')).toBeVisible();

    // Connected: the dialog closes, the chip shows the shortened address and has focus.
    await expect(dlg).toBeHidden({ timeout: 15_000 });
    const chip = bar.getByTestId('wallet-chip');
    await expect(chip).toHaveText(/0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}/);
    await expect(chip).toBeFocused();
    await expect(chip).not.toHaveClass(/is-wrong/);

    // Account menu: network, address, Copy address, Disconnect. Escape closes it and returns focus to the chip.
    await chip.click();
    const menu = bar.getByTestId('wallet-menu');
    await expect(menu.getByTestId('network-chip')).toHaveText(/Robinhood Chain testnet|Local anvil/);
    await expect(menu.getByRole('button', { name: 'Disconnect' })).toBeVisible();
    await expect(menu.getByTestId('switch-network')).toHaveCount(0);
    await page.screenshot({ path: `test-results/wallet-menu-${vp.name}.png` });
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(chip).toBeFocused();

    // Wrong network: the chip turns red; the menu offers "Switch to …", which brings the wallet back.
    await page.evaluate(() => {
      const w = window as unknown as { __wallets: Record<string, { chainId: string }>; __emit_alpha: (e: string, v: unknown) => void };
      w.__wallets.alpha.chainId = '0x1';
      w.__emit_alpha('chainChanged', '0x1');
    });
    await expect(chip).toHaveClass(/is-wrong/);
    await expect(chip).toContainText('Wrong network');
    await chip.click();
    await expect(menu.getByTestId('switch-network')).toBeVisible();
    await page.screenshot({ path: `test-results/wallet-wrong-network-${vp.name}.png` });
    await menu.getByTestId('switch-network').click();
    await expect(chip).not.toHaveClass(/is-wrong/);
    await expect(menu.getByTestId('switch-network')).toHaveCount(0);

    // Disconnect from the menu returns to the single Connect button, with focus on it.
    await menu.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByTestId('connect-wallet')).toBeVisible();
    await expect(page.getByTestId('connect-wallet')).toBeFocused();
  });
}
