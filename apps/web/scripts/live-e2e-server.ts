/*
 * Local server for the live-app end-to-end test (e2e/live.spec.ts). Everything stays on 127.0.0.1:
 *   1. anvil on port 8547 (chain 31337, unlocked test accounts, no real keys),
 *   2. QVaultFactory deployed from the compiled bytecode (@qeep/abi),
 *   3. `next dev` with NEXT_PUBLIC_QEEP_ENV=dev pointed at anvil, in its own dist directory. With LIVE_PROD=1 it
 *      is a production build instead, which checks the production Content-Security-Policy.
 * The factory address is written to test-results/live-e2e.json for the test. No public network is touched.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createPublicClient, createWalletClient, http, type Hex } from 'viem';
import { foundry } from 'viem/chains';
import { qVaultFactoryAbi, qVaultFactoryBytecode } from '@qeep/abi';

const ANVIL_PORT = Number(process.env.LIVE_ANVIL_PORT || 8547);
const WEB_PORT = Number(process.env.LIVE_WEB_PORT || 3005);
const RPC = `http://127.0.0.1:${ANVIL_PORT}`;
const children: ChildProcess[] = [];

const stop = () => {
  for (const c of children) c.kill('SIGTERM');
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

async function main() {
  const bin = [join(homedir(), '.foundry', 'bin', 'anvil'), 'anvil'].find((p) => !p.includes('/') || existsSync(p))!;
  children.push(spawn(bin, ['--host', '127.0.0.1', '--port', String(ANVIL_PORT), '--chain-id', '31337', '--silent'], { stdio: 'ignore' }));
  const pub = createPublicClient({ chain: foundry, transport: http(RPC) });
  for (let i = 0; ; i++) {
    try {
      await pub.getChainId();
      break;
    } catch {
      if (i > 100) throw new Error('anvil did not start');
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const [deployer] = (await pub.request({ method: 'eth_accounts' } as never)) as `0x${string}`[];
  const wallet = createWalletClient({ chain: foundry, transport: http(RPC) });
  const hash = await wallet.deployContract({ abi: qVaultFactoryAbi, bytecode: qVaultFactoryBytecode as Hex, args: [deployer, [], false, 0n, 0n], account: deployer, chain: foundry });
  const factory = (await pub.waitForTransactionReceipt({ hash })).contractAddress!;
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/live-e2e.json', JSON.stringify({ rpc: RPC, factory }, null, 2));
  console.log(`[live-e2e] anvil ${RPC}, factory ${factory}`);

  const prod = process.env.LIVE_PROD === '1';
  const env = {
    ...process.env,
    NEXT_DIST_DIR: '.next-live',
    NEXT_PUBLIC_QEEP_ENV: 'dev',
    NEXT_PUBLIC_CHAIN_ID: '31337',
    NEXT_PUBLIC_RPC_URL: RPC,
    NEXT_PUBLIC_FACTORY_ADDRESS: factory,
    NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: '',
    DATABASE_URL: '',
  };
  if (prod) execFileSync('pnpm', ['exec', 'next', 'build'], { stdio: 'inherit', env });
  const web = spawn('pnpm', ['exec', 'next', prod ? 'start' : 'dev', '--port', String(WEB_PORT)], { stdio: 'inherit', env });
  children.push(web);
  web.on('exit', (code) => {
    for (const c of children) c.kill('SIGTERM');
    process.exit(code ?? 0);
  });
}

main().catch((e) => {
  console.error(e);
  for (const c of children) c.kill('SIGTERM');
  process.exit(1);
});
