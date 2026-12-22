/*
 * Live network configuration (P3 step 3.5). Public chain facts come from the DR-40 research record
 * (CLAUDE.md section 10.5); the factory address comes from deployments/<chainId>.json.
 *
 * `NEXT_PUBLIC_CHAIN_ID=31337` with `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_FACTORY_ADDRESS` points the app at a
 * local anvil node for end-to-end tests. Mainnet (4663) is not configured while step 3.6 is deferred (DR-67).
 */
import { defineChain, getAddress, type Address, type Chain } from 'viem';
import testnet from '../../../../deployments/46630.json';

export interface LiveNetwork {
  chain: Chain;
  name: string;
  rpcUrl: string;
  explorer: string | null;
  factory: Address;
  /** First block the factory could have emitted VaultCreated in (RPC log fallback for restore). */
  fromBlock: bigint;
}

const env = {
  chainId: Number(process.env.NEXT_PUBLIC_CHAIN_ID || '46630'),
  rpcUrl: (process.env.NEXT_PUBLIC_RPC_URL || '').trim(),
  explorer: (process.env.NEXT_PUBLIC_EXPLORER_URL || '').trim().replace(/\/+$/, ''),
  factory: (process.env.NEXT_PUBLIC_FACTORY_ADDRESS || '').trim(),
};

const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;

function robinhoodTestnet(): LiveNetwork {
  const rpcUrl = env.rpcUrl || 'https://rpc.testnet.chain.robinhood.com';
  const explorer = env.explorer || 'https://explorer.testnet.chain.robinhood.com';
  const chain = defineChain({
    id: 46630,
    name: 'Robinhood Chain Testnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    blockExplorers: { default: { name: 'Blockscout', url: explorer } },
    contracts: { multicall3: { address: MULTICALL3 } },
    testnet: true,
  });
  return {
    chain,
    name: 'Robinhood Chain testnet',
    rpcUrl,
    explorer,
    factory: getAddress(env.factory || testnet.factory),
    fromBlock: BigInt(testnet.indexerStartBlock),
  };
}

function localAnvil(): LiveNetwork | null {
  if (!env.rpcUrl || !/^0x[0-9a-fA-F]{40}$/.test(env.factory)) return null;
  const chain = defineChain({
    id: 31337,
    name: 'Anvil',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [env.rpcUrl] } },
    testnet: true,
  });
  return { chain, name: 'Local anvil', rpcUrl: env.rpcUrl, explorer: null, factory: getAddress(env.factory), fromBlock: 0n };
}

/** The network this build talks to, or null when the build has no live network (Demo). */
export const LIVE_NETWORK: LiveNetwork | null = env.chainId === 46630 ? robinhoodTestnet() : env.chainId === 31337 ? localAnvil() : null;

export const explorerTx = (hash: string): string | null => (LIVE_NETWORK?.explorer ? `${LIVE_NETWORK.explorer}/tx/${hash}` : null);
export const explorerAddress = (a: string): string | null => (LIVE_NETWORK?.explorer ? `${LIVE_NETWORK.explorer}/address/${a}` : null);

/** The live app runs only in Testnet and Dev builds that have a network. Demo builds keep the honest P1 entry. */
export const LIVE_ENABLED: boolean = (process.env.NEXT_PUBLIC_QEEP_ENV === 'testnet' || process.env.NEXT_PUBLIC_QEEP_ENV === 'dev') && LIVE_NETWORK !== null;
