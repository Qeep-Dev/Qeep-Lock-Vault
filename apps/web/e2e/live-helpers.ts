import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

/* Shared by the live app end-to-end tests (playwright.live.config.ts). */
export interface LiveCfg {
  rpc: string;
  factory: string;
  /** 31337 unless the server runs a fork (fork-e2e-server.ts). */
  chainId?: number;
}
export const cfg = () => JSON.parse(readFileSync(process.env.LIVE_CFG || 'test-results/live-e2e.json', 'utf8')) as LiveCfg;

export async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(cfg().rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = (await res.json()) as { result: T; error?: { message: string } };
  if (j.error) throw new Error(j.error.message);
  return j.result;
}

const cspViolations: string[] = [];
/** Every page of the live app runs under the Content-Security-Policy without a single violation (AC-44). */
export function noCspViolations() {
  expect(cspViolations.splice(0)).toEqual([]);
}

export async function injectWallet(page: Page, account: string) {
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text());
  });
  await page.addInitScript(
    ({ rpcUrl, account, chainId }) => {
      let id = 0;
      const own = '0x' + chainId.toString(16);
      const send = async (method: string, params: unknown[] = []) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
        if (method === 'eth_chainId') return ctl.chainId;
        if (method === 'net_version') return String(chainId);
        if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') {
          if (ctl.chainId !== own) ctl.emit('chainChanged', (ctl.chainId = own));
          return null;
        }
        if (method === 'wallet_requestPermissions' || method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
        if (method === 'eth_sendTransaction') {
          ctl.sent.push((params[0] as { data?: string }).data);
          if (ctl.rejectNext) {
            ctl.rejectNext = false;
            throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
          }
        }
        const res = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
        const j = await res.json();
        if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
        return j.result;
      };
      // Tests switch the wallet to another network or make it refuse the next transaction.
      const ctl = { chainId: own, rejectNext: false, sent: [] as unknown[], emit: (ev: string, ...a: unknown[]) => (listeners[ev] ?? []).forEach((f) => f(...a)) };
      (window as unknown as { __wallet: typeof ctl }).__wallet = ctl;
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
    { rpcUrl: cfg().rpc, account, chainId: cfg().chainId ?? 31337 },
  );
}

/** Creates and backs up a Q-Key with the generated passphrase; the caller has already opened step 1. */
export async function backUpQKey(page: Page, button = 'Download Q-Key backup'): Promise<{ file: string; pass: string }> {
  await expect(page.getByText('Root ready.')).toBeVisible({ timeout: 180_000 });
  await page.getByRole('button', { name: 'Continue to backup' }).click();
  // Generated passphrase (default): 7 words, saved by the user before the backup can be downloaded.
  const words = await page.getByTestId('generated-passphrase').locator('li').allInnerTexts();
  const pass = words.map((w) => w.trim()).join(' ');
  expect(words).toHaveLength(7);
  await expect(page.getByRole('button', { name: button })).toBeDisabled();
  await page.getByText('I saved this passphrase in a safe place').click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const file = await (await dl).path();
  await page.locator('#bf').setInputFiles(file);
  await page.locator('#pp3').fill(pass);
  await page.getByRole('button', { name: 'Confirm backup' }).click();
  return { file, pass };
}
