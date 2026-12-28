import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { encodeFunctionData, erc20Abi, pad, parseAbi, type Hex } from 'viem';
import { backUpQKey, cfg as base, injectWallet, noCspViolations, rpc, type LiveCfg } from './live-helpers';

/*
 * Mainnet rehearsal on a local fork of chain 4663 (playwright.fork.config.ts): the contracts come from the real
 * deployment scripts, the tokens are the real ones, and the indexer, database, Timekeeper, and API run with the mainnet
 * settings. Covers AC-19, AC-31, AC-36, AC-39, AC-40, and AC-41 locally. Nothing is sent to a public network.
 */
type ForkCfg = LiveCfg & { accounts: Record<'creator' | 'stranger' | 'backup' | 'dest' | 'holder', Hex>; hold: string; telegram: string; webhookSecret: string };
const cfg = () => base() as ForkCfg;

const TOKENS = {
  TSLA: { address: '0x322F0929c4625eD5bAd873c95208D54E1c003b2d', unit: 10n ** 18n },
  NVDA: { address: '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC', unit: 10n ** 18n },
  USDG: { address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', unit: 10n ** 6n },
} as const;
/** Access registry of the Stock Tokens and the issuer account that may block addresses (contracts/test/MainnetFork.t.sol). */
const REGISTRY = '0xe10b6f6B275de231345c20D14Ab812db62151b00';
const BLOCKER = '0x913ca87347391218e5de2c17c5a0aeba8b0b28fd';

const ethOf = async (a: string) => BigInt(await rpc<string>('eth_getBalance', [a, 'latest']));
const tokenOf = async (t: keyof typeof TOKENS, a: Hex) =>
  BigInt(await rpc<string>('eth_call', [{ to: TOKENS[t].address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [a] }) }, 'latest']));
async function send(tx: { from: string; to: string; data?: Hex; value?: string }) {
  const hash = await rpc<string>('eth_sendTransaction', [tx]);
  await expect.poll(async () => (await rpc<{ status: string } | null>('eth_getTransactionReceipt', [hash]))?.status).toBe('0x1');
}
const messages = async () => (await (await fetch(cfg().telegram)).json()) as { chat_id: string; text: string; at: number }[];

async function connect(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.getByTestId('connect-wallet').click();
  await page.getByRole('button', { name: 'Browser wallet' }).first().click();
}
/** Setup from step 1 to the new vault. Returns the vault address and its Q-Key backup. */
async function createVault(page: Page, backup: string, limit: RegExp) {
  await page.getByRole('button', { name: 'Create Q-Key' }).click();
  const key = await backUpQKey(page);
  await page.getByText('1 hour', { exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('#ba').fill(backup);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText(limit)).toBeVisible();
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.waitForURL(/\/app\/v\/4663\/0x[0-9a-f]{40}\/overview/, { timeout: 90_000 });
  return { ...key, vault: page.url().match(/0x[0-9a-f]{40}/)![0] as Hex };
}
async function authorize(page: Page, done: string | RegExp, button = 'Authorize with Q-Key', also?: string) {
  await page.locator('dialog[open]').getByRole('button', { name: button }).click();
  await expect(page.getByTestId('toast')).toContainText(done, { timeout: 60_000 });
  if (also) await expect(page.getByTestId('toast')).toContainText(also);
  else await expect(page.getByTestId('toast')).not.toContainText('Not sent');
  await page.getByTestId('toast').getByRole('button', { name: 'Dismiss' }).click();
}
const tab = async (page: Page, name: string) => {
  await page.getByRole('link', { name, exact: true }).first().click();
  await page.waitForURL(new RegExp(`/${name.toLowerCase()}$`));
};

test.afterEach(noCspViolations);

test('mainnet rehearsal: gate, vault, Stock Tokens, notification, restricted Spill, restore, go-live', async ({ page, browser, request }) => {
  const { accounts: a, factory } = cfg();
  const api = async (path: string) => (await request.get(`/api/v1${path}`)).json();

  await test.step('mainnet copy', async () => {
    await page.goto('/');
    await expect(page.locator('body')).toContainText('QEEP beta on Robinhood Chain, 2026.');
    expect(await page.locator('body').innerText()).not.toMatch(/test assets|audited|bug bounty/i);
  });

  await test.step('the gate refuses a wallet that is not on the list', async () => {
    const c = await browser.newContext();
    const p = await c.newPage();
    await injectWallet(p, a.stranger);
    await p.goto('/app/setup');
    await connect(p);
    await expect(p.getByTestId('creation-gate')).toContainText('This wallet is not on the beta list');
    await c.close();
  });

  await injectWallet(page, a.creator);
  await page.goto('/app/setup');
  await expect(page.locator('body')).toContainText('Beta. Start with a small amount.');
  await connect(page);
  const { vault, file, pass } = await test.step('the allowlisted wallet creates a vault', () => createVault(page, a.backup, /^0\.1 ETH until /));

  await test.step('ETH limit in the app and in the contract', async () => {
    await tab(page, 'Deposit');
    await page.locator('#depAmt').fill('0.2');
    await expect(page.getByTestId('cap-error')).toHaveText('You can add up to 0.1 ETH.');
    await page.locator('#depAmt').fill('0.05');
    await page.getByRole('button', { name: 'Deposit ETH' }).click();
    await expect(page.locator('.asset__bal b').first()).toHaveText('0.05 ETH', { timeout: 30_000 });
    const over = { from: a.holder, to: vault, value: '0x' + (6n * 10n ** 16n).toString(16) };
    await expect(rpc('eth_estimateGas', [over])).rejects.toThrow(/revert/i);
  });

  await test.step('real tokens arrive, and the indexer suggests them for Spill', async () => {
    for (const t of Object.values(TOKENS)) {
      await rpc('anvil_dealERC20', [a.holder, t.address, '0x' + (2n * t.unit).toString(16)]);
      await send({ from: a.holder, to: t.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [vault, 2n * t.unit] }) });
    }
    await tab(page, 'Overview');
    const box = page.getByTestId('spill-suggestions');
    for (const s of Object.keys(TOKENS)) {
      const row = box.locator('.role').filter({ hasText: `2 ${s}` });
      await expect(row).toBeVisible({ timeout: 120_000 });
      await row.getByRole('button', { name: 'Add to Spill' }).click();
      await authorize(page, `Asset added: ${s}: confirmed`);
    }
    await expect(box).toHaveCount(0);
    await page.screenshot({ path: 'test-results/fork-overview.png', fullPage: true });
  });

  await test.step('Telegram opt-in through the webhook', async () => {
    await tab(page, 'Security');
    const nt = page.getByTestId('notifications');
    await nt.getByRole('button', { name: 'Connect Telegram' }).click();
    const link = await nt.getByRole('link', { name: 'Open in Telegram' }).getAttribute('href');
    expect(link).toContain('t.me/qeep_rehearsal_bot?start=');
    const update = { message: { text: `/start ${new URL(link!).searchParams.get('start')}`, chat: { id: 4663001, type: 'private' } } };
    expect((await request.post('/api/v1/telegram/webhook', { data: update, headers: { 'x-telegram-bot-api-secret-token': 'wrong' } })).status()).toBe(401);
    expect((await request.post('/api/v1/telegram/webhook', { data: update, headers: { 'x-telegram-bot-api-secret-token': cfg().webhookSecret } })).status()).toBe(200);
    await expect.poll(async () => (await messages()).map((m) => m.text).join()).toContain('QEEP notifications are on for this chat');
  });

  await test.step('request 1 TSLA; the notification arrives once', async () => {
    await tab(page, 'Withdrawals');
    await page.locator('#wAsset').click();
    await page.getByRole('option', { name: /TSLA/ }).click();
    await page.locator('#wTo').fill(a.dest);
    await page.locator('#wAmt').fill('1');
    await page.getByRole('button', { name: 'Review and authorize' }).click();
    await expect(page.locator('dialog[open]')).toContainText('Robinhood Chain');
    const t0 = Date.now();
    await authorize(page, 'confirmed');
    const alerts = async () => (await messages()).filter((m) => /Withdrawal requested/.test(m.text));
    await expect.poll(async () => (await alerts()).length, { timeout: 120_000 }).toBe(1);
    const [m] = await alerts();
    console.log(`notification after ${Math.round((m.at - t0) / 1000)} s:\n${m.text}`);
    expect(String(m.chat_id)).toBe('4663001');
    expect(m.text).toContain('1 TSLA (0x322f…3b2d)');
    expect(JSON.stringify(m)).toContain(`https://qeep.invalid/app/v/4663/${vault}/withdrawals/1`);
    await page.waitForTimeout(12_000); // two more worker cycles
    expect(await alerts()).toHaveLength(1);
  });

  await test.step('execute after the Drip', async () => {
    await rpc('evm_increaseTime', [3700]);
    await rpc('evm_mine');
    await page.getByTestId('req-1').getByRole('button', { name: 'Execute withdrawal' }).click({ timeout: 60_000 });
    await expect(page.getByTestId('req-1')).toContainText('Executed', { timeout: 60_000 });
    expect(await tokenOf('TSLA', a.dest)).toBe(TOKENS.TSLA.unit);
  });

  await test.step('Spill while the issuer blocks the Backup address', async () => {
    await rpc('anvil_impersonateAccount', [BLOCKER]);
    await rpc('anvil_setBalance', [BLOCKER, '0x' + (10n ** 18n).toString(16)]);
    const list = (fn: 'blockAccounts' | 'unblockAccounts') => send({ from: BLOCKER, to: REGISTRY, data: encodeFunctionData({ abi: parseAbi(['function blockAccounts(address[])', 'function unblockAccounts(address[])']), functionName: fn, args: [[a.backup]] }) });
    await list('blockAccounts');
    const spill = async (left?: string) => {
      await tab(page, 'Security');
      await page.getByRole('button', { name: 'Emergency Spill…' }).click();
      await authorize(page, 'Emergency Spill: confirmed', 'Authorize and spill', left);
    };
    await spill('Not sent, still in the vault: TSLA, NVDA.');
    expect(await ethOf(a.backup)).toBe(5n * 10n ** 16n);
    expect(await tokenOf('USDG', a.backup)).toBe(2n * TOKENS.USDG.unit);
    expect(await tokenOf('TSLA', vault)).toBe(TOKENS.TSLA.unit);
    expect(await tokenOf('NVDA', vault)).toBe(2n * TOKENS.NVDA.unit);
    await tab(page, 'Overview');
    await expect(page.getByTestId('activity')).toContainText('Spill could not send an asset', { timeout: 60_000 });
    await page.screenshot({ path: 'test-results/fork-spill-blocked.png', fullPage: true });
    await list('unblockAccounts');
    await spill();
    expect(await tokenOf('TSLA', a.backup)).toBe(TOKENS.TSLA.unit);
    expect(await tokenOf('NVDA', a.backup)).toBe(2n * TOKENS.NVDA.unit);
  });

  await test.step('the read model matches the chain', async () => {
    await expect.poll(async () => (await api(`/vaults/4663/${vault}`)).data?.leavesUsed, { timeout: 60_000 }).toBe(6); // 3 assets, 1 request, 2 Spills
    const status = await api('/status?chainId=4663');
    expect(status.data.freshness).toBe('fresh');
    const events = (await api(`/vaults/4663/${vault}/activity?limit=100`)).data.map((e: { event: string }) => e.event);
    for (const e of ['VaultCreated', 'EthReceived', 'Transfer', 'AssetAdded', 'WithdrawRequested', 'WithdrawExecuted', 'Spilled', 'SpillAsset']) expect(events).toContain(e);
    expect((await api('/status?chainId=46630')).error.code).toBe('unsupported_chain');
  });

  await test.step('restore on another device, and refuse a testnet backup', async () => {
    const c = await browser.newContext();
    const p = await c.newPage();
    const old = test.info().outputPath('testnet.json');
    writeFileSync(old, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), chainId: undefined }));
    await p.goto('/app/restore');
    await p.waitForLoadState('networkidle');
    await p.locator('#rf').setInputFiles(old);
    await p.locator('#rp').fill(pass);
    await p.getByRole('button', { name: 'Restore Q-Key' }).click();
    await expect(p.getByText(/belongs to Robinhood Chain testnet\./)).toBeVisible();
    await p.locator('#rf').setInputFiles(file);
    await p.locator('#rp').fill(pass);
    await p.getByRole('button', { name: 'Restore Q-Key' }).click();
    await expect(p.getByTestId('vault-matches')).toContainText(a.backup, { timeout: 120_000, ignoreCase: true });
    await p.getByRole('button', { name: 'This is my vault' }).click();
    await p.getByRole('link', { name: 'Open vault' }).click();
    await expect(p.getByText('1,018 of 1,024')).toBeVisible({ timeout: 60_000 });
    await c.close();
  });

  await test.step('go-live: the Safe sets the final limit, then opens the gate', async () => {
    writeFileSync(`${cfg().hold}/golive`, '');
    await expect.poll(() => existsSync(`${cfg().hold}/live`), { timeout: 180_000, intervals: [1000] }).toBe(true);
    const gate = await rpc<string>('eth_call', [{ to: factory, data: encodeFunctionData({ abi: parseAbi(['function betaGate() view returns (bool)']) }) }, 'latest']);
    expect(gate).toBe(pad('0x0'));
    const c = await browser.newContext({ acceptDownloads: true });
    const p = await c.newPage();
    await injectWallet(p, a.stranger);
    await p.goto('/app/setup');
    await connect(p);
    const second = await createVault(p, a.dest, /^0\.5 ETH until /);
    expect(second.vault).not.toBe(vault);
    await expect(p.getByText('1,024 of 1,024')).toBeVisible({ timeout: 60_000 });
    await c.close();
  });
});
