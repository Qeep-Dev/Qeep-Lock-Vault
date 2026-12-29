import { readFileSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { encodeFunctionData, parseAbi, type Address } from 'viem';
import { backUpQKey, cfg, injectWallet, noCspViolations, rpc } from './live-helpers';

/*
 * Beta rules on local anvil: the creation gate (UF-04), the ETH limit before a deposit (UF-07, AC-40), and a Q-Key
 * backup that works on its own network only (UF-06). The factory owner is anvil's first unlocked account.
 */
const abi = parseAbi(['function setBetaGate(bool)', 'function setAllowed(address,bool)', 'function setBetaCap(uint256,uint64)']);
async function owner(functionName: 'setBetaGate' | 'setAllowed' | 'setBetaCap', args: unknown[]) {
  const [from] = await rpc<string[]>('eth_accounts');
  const hash = await rpc<string>('eth_sendTransaction', [{ from, to: cfg().factory, data: encodeFunctionData({ abi, functionName, args } as never) }]);
  await expect.poll(async () => (await rpc<{ status: string } | null>('eth_getTransactionReceipt', [hash]))?.status).toBe('0x1');
}

test.afterEach(noCspViolations);
test.afterAll(async () => {
  await owner('setBetaGate', [false]);
  await owner('setBetaCap', [0n, 0n]);
});

test('gate before the Q-Key, ETH limit before the deposit, and a backup from another network', async ({ page }) => {
  const accounts = await rpc<string[]>('eth_accounts');
  const [payer, backup] = [accounts[7], accounts[8]];
  const now = BigInt((await rpc<{ timestamp: string }>('eth_getBlockByNumber', ['latest', false])).timestamp);
  await owner('setBetaCap', [5n * 10n ** 17n, now + 180n * 86400n]);
  await owner('setBetaGate', [true]);
  await injectWallet(page, payer);

  // The gate is checked before any Q-Key exists, first without a wallet, then with one that is not on the list.
  await page.goto('/app/setup');
  const gate = page.getByTestId('creation-gate');
  await expect(gate).toContainText('Only wallets on the beta list');
  await expect(page.getByRole('button', { name: 'Create Q-Key' })).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await expect(gate).toContainText('Connect your wallet to create a vault');
  expect((await new AxeBuilder({ page }).include('[data-testid="creation-gate"]').analyze()).violations).toEqual([]);
  await page.screenshot({ path: 'test-results/live-gate-connect.png' });
  // The card's own button opens the same picker and gets the focus back when the picker is closed.
  const connect = gate.getByRole('button', { name: 'Connect wallet' });
  await expect(async () => {
    await connect.click({ timeout: 2000 });
    await expect(page.getByRole('dialog', { name: 'Connect a wallet' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Connect a wallet' })).toBeHidden();
  await expect(connect).toBeFocused();
  await connect.click();
  await page.getByRole('button', { name: 'Browser wallet' }).first().click();
  await expect(gate).toContainText('This wallet is not on the beta list');
  expect((await new AxeBuilder({ page }).include('[data-testid="creation-gate"]').analyze()).violations).toEqual([]);
  await page.screenshot({ path: 'test-results/live-gate.png' });

  await owner('setAllowed', [payer as Address, true]);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Create Q-Key' }).click();
  const { file, pass } = await backUpQKey(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('#ba').fill(backup);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText(/^0\.5 ETH until /)).toBeVisible();
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.waitForURL(/\/app\/v\/31337\/0x[0-9a-f]{40}\/overview/, { timeout: 60_000 });

  // The limit is shown and enforced before the wallet opens.
  await page.getByRole('link', { name: 'Deposit', exact: true }).first().click();
  await page.waitForURL(/\/deposit$/);
  await expect(page.getByTestId('cap-note')).toContainText('0.5 ETH per vault until');
  const deposit = page.getByRole('button', { name: 'Deposit ETH' });
  await page.locator('#depAmt').fill('0.6');
  await expect(page.getByTestId('cap-error')).toHaveText('You can add up to 0.5 ETH.');
  await expect(deposit).toBeDisabled();
  await page.locator('#depAmt').fill('0.4');
  await expect(page.getByTestId('cap-error')).toHaveCount(0);
  await deposit.click();
  await expect(page.locator('.asset__bal b').first()).toHaveText('0.4 ETH', { timeout: 30_000 });
  await expect(page.locator('#depAmt')).toHaveValue(''); // the form clears itself once the deposit is confirmed
  await page.locator('#depAmt').fill('0.2');
  await expect(page.getByTestId('cap-error')).toHaveText('You can add up to 0.1 ETH.');
  await expect(deposit).toBeDisabled();
  await page.screenshot({ path: 'test-results/live-cap.png', fullPage: true });

  // A backup names its network. Another network's file is refused, and so is one made before files named a network.
  const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  expect(json.chainId).toBe(31337);
  const restore = async (name: string, content: Record<string, unknown>, message: RegExp) => {
    const path = test.info().outputPath(name);
    writeFileSync(path, JSON.stringify(content));
    await page.goto('/app/restore');
    await page.waitForLoadState('networkidle');
    await page.locator('#rf').setInputFiles(path);
    await page.locator('#rp').fill(pass);
    await page.getByRole('button', { name: 'Restore Q-Key' }).click();
    await expect(page.getByText(message)).toBeVisible({ timeout: 60_000 });
  };
  await restore('mainnet.json', { ...json, chainId: 4663 }, /belongs to Robinhood Chain\. .*cannot be used on Local anvil/);
  await restore('old.json', { ...json, chainId: undefined }, /belongs to Robinhood Chain testnet\./);

  // The right file: the user sees whose settings the vault has, and can refuse it.
  await page.locator('#rf').setInputFiles(file);
  await page.locator('#rp').fill(pass);
  await page.getByRole('button', { name: 'Restore Q-Key' }).click();
  const matches = page.getByTestId('vault-matches');
  await expect(matches).toContainText(backup, { timeout: 180_000, ignoreCase: true });
  await matches.getByRole('button', { name: 'This is not mine' }).click();
  await expect(page.getByText('Nothing was restored.')).toBeVisible();
});
