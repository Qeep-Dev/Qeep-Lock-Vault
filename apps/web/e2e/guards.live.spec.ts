import { readFileSync } from 'node:fs';
import { importBackup } from '@qeep/sdk/storage';
import { expect, test, type Page } from '@playwright/test';
import { backUpQKey, injectWallet, noCspViolations, rpc } from './live-helpers';

/*
 * What the live app does when something is off, on local anvil: a rejected transaction (AC-26), the wrong network and a
 * dead RPC (AC-25), an indexer that lags (AC-31), and no connection (AC-35). It also records everything the page sends
 * or logs and checks that the passphrase and the Q-Key seed are never in it (AC-44). The Q-Key is a throwaway.
 */
type Wallet = { chainId: string; rejectNext: boolean; sent: string[]; emit: (ev: string, ...a: unknown[]) => void };
const wallet = <T,>(page: Page, fn: (w: Wallet) => T) => page.evaluate(`(${fn.toString()})(window.__wallet)`) as Promise<T>;

test.afterEach(noCspViolations);

test('rejection, wrong network, dead RPC, lagging indexer, offline, and no secret leaves the page', async ({ page, context }) => {
  const [, , , , , , payer, backup, dest] = await rpc<string[]>('eth_accounts');
  const traffic: string[] = [];
  page.on('request', (r) => traffic.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ''}`));
  page.on('console', (m) => traffic.push(m.text()));
  await injectWallet(page, payer);

  await page.goto('/app/setup');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Create Q-Key' }).click();
  const { file, pass } = await backUpQKey(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('#ba').fill(backup);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Review' }).click();
  await page.getByTestId('connect-wallet').click();
  await page.getByRole('button', { name: 'Browser wallet' }).first().click();
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.waitForURL(/\/app\/v\/31337\/0x[0-9a-f]{40}\/overview/, { timeout: 60_000 });
  const vault = page.url().match(/0x[0-9a-f]{40}/)![0];
  await rpc('eth_sendTransaction', [{ from: payer, to: vault, value: '0x' + (10n ** 18n).toString(16) }]);
  await expect(page.locator('.asset__bal b').first()).toHaveText('1 ETH', { timeout: 30_000 });
  await page.getByRole('link', { name: 'Withdrawals', exact: true }).click();
  await page.waitForURL(/\/withdrawals$/);

  const dlg = page.locator('dialog[open]');
  const review = async () => {
    await page.locator('#wTo').fill(dest);
    await page.locator('#wAmt').fill('0.2');
    await page.getByRole('button', { name: 'Review and authorize' }).click();
  };
  const authorize = dlg.getByRole('button', { name: 'Authorize with Q-Key' });

  // AC-26: the wallet refuses; "Send again" sends the identical signed payload with the same one-time key.
  await review();
  await expect(dlg.getByText('One-time key 1 of 1,024')).toBeVisible({ timeout: 30_000 });
  await wallet(page, (w) => ((w.sent = []), (w.rejectNext = true)));
  await authorize.click();
  await expect(dlg.getByRole('alert')).toContainText('That did not go through.', { timeout: 60_000 });
  await page.screenshot({ path: 'test-results/live-rejected.png' });
  await dlg.getByRole('button', { name: 'Send again' }).click();
  await expect(page.getByTestId('toast')).toContainText('One-time key 1 used.', { timeout: 60_000 });
  const sent = await wallet(page, (w) => w.sent);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toBe(sent[0]);

  // AC-25: the wallet is on another network; nothing can be signed or sent until it switches back.
  await wallet(page, (w) => w.emit('chainChanged', (w.chainId = '0x1')));
  await expect(page.getByTestId('wrong-network')).toContainText('Switch to Local anvil to continue.');
  await review();
  await expect(dlg.getByText('One-time key 2 of 1,024')).toBeVisible({ timeout: 30_000 });
  await expect(authorize).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByTestId('wallet-chip').click();
  await page.getByRole('button', { name: 'Switch to Local anvil' }).click();
  await expect(page.getByTestId('wrong-network')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // AC-25: the RPC is down; the dialog explains it and does not sign with the data already on screen.
  const rpcHost = (u: URL) => u.port === '8547';
  await page.route(rpcHost, (r) => r.abort());
  await review();
  await expect(dlg.getByRole('alert')).toBeVisible({ timeout: 60_000 });
  await expect(authorize).toBeDisabled();
  await page.screenshot({ path: 'test-results/live-rpc-down.png' });
  await page.keyboard.press('Escape');
  await page.unroute(rpcHost);

  // AC-35: offline, the banner marks the data as old and no action can start.
  await review();
  await expect(authorize).toBeEnabled({ timeout: 30_000 });
  await context.setOffline(true);
  await expect(authorize).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('offline-banner')).toContainText('may be out of date');
  await context.setOffline(false);
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);

  // AC-31: the indexer lags; the banner names the block, and signing still reads the chain itself (DR-04).
  await page.route('**/api/v1/status**', (r) =>
    r.fulfill({ json: { data: { freshness: 'stale', indexedBlock: 5, headBlock: 500, safeBlock: 5, lagSeconds: 95 }, meta: {} } }),
  );
  await page.reload();
  await expect(page.getByTestId('sync-banner')).toHaveText('Syncing. Showing vault data as of block 5.', { timeout: 30_000 });
  await expect(page.getByTestId('side-network')).toContainText('Syncing');
  await page.locator('#unlockPass').fill(pass);
  await page.getByRole('button', { name: 'Unlock Q-Key' }).click();
  await expect(page.getByText('Q-Key unlocked in this tab.')).toBeVisible({ timeout: 60_000 });
  await review();
  await authorize.click();
  await expect(page.getByTestId('toast')).toContainText('One-time key 2 used.', { timeout: 60_000 });

  // AC-44: nothing the page sent or logged holds the passphrase or the seed, in any common encoding.
  const { seed } = await importBackup(readFileSync(file, 'utf8'), pass);
  const raw = Buffer.from(seed);
  const all = traffic.join('\n').toLowerCase();
  expect(traffic.length).toBeGreaterThan(20);
  for (const secret of [raw.toString('hex'), raw.toString('base64'), raw.toString('base64url'), pass, pass.replaceAll(' ', '-'), encodeURIComponent(pass), pass.replaceAll(' ', '+')])
    expect(all.includes(secret.toLowerCase())).toBe(false);
  // On the device, only the encrypted form is stored.
  const stored = await page.evaluate(async () => {
    const out: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok, no) => { const q = indexedDB.open(name!); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
      for (const s of [...db.objectStoreNames]) {
        const rows = await new Promise<unknown[]>((ok, no) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
        out.push(JSON.stringify(rows, (_, v) => (typeof v === 'bigint' ? v.toString() : v instanceof Uint8Array ? [...v].map((b) => b.toString(16).padStart(2, '0')).join('') : v)));
      }
      db.close();
    }
    return out.join('\n').toLowerCase();
  });
  expect(stored).toContain('argon2id');
  expect(stored.includes(raw.toString('hex')) || stored.includes(raw.toString('base64').toLowerCase()) || stored.includes(pass)).toBe(false);
});
