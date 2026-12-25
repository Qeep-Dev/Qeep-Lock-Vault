/*
 * Live network configuration. Public chain facts come from the DR-40 research records (CLAUDE.md sections 10.5 and
 * 10.6). next.config.ts resolves the factory from deployments/<chainId>.json at build time (config/deployment.ts), so
 * a build knows one network only.
 *
 * `NEXT_PUBLIC_CHAIN_ID=31337` with `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_FACTORY_ADDRESS` points the app at a
 * local anvil node for end-to-end tests.
 */
import { defineChain, getAddress, type Address, type Chain } from 'viem';
import { MAINNET_ID, TESTNET_ID, isLocalUrl, type Deployment } from '@/config/deployment';

export interface LiveNetwork {
  chain: Chain;
  name: string;
  /** Endpoint of the app's own reads. The wallet gets the public endpoint from `chain`. */
  rpcUrl: string;
  explorer: string | null;
  /** The explorer's API answers browsers, so token icons can come from it. */
  explorerApi: boolean;
  factory: Address;
  /** First block the factory could have emitted VaultCreated in (log search for restore). */
  fromBlock: bigint;
}

interface KnownNetwork {
  name: string;
  chainName: string;
  rpc: string;
  explorer: string;
  explorerApi: boolean;
  testnet: boolean;
}

const KNOWN: Record<number, KnownNetwork> = {
  [MAINNET_ID]: {
    name: 'Robinhood Chain',
    chainName: 'Robinhood Chain',
    rpc: 'https://rpc.mainnet.chain.robinhood.com',
    explorer: 'https://robinhoodchain.blockscout.com',
    explorerApi: false,
    testnet: false,
  },
  [TESTNET_ID]: {
    name: 'Robinhood Chain testnet',
    chainName: 'Robinhood Chain Testnet',
    rpc: 'https://rpc.testnet.chain.robinhood.com',
    explorer: 'https://explorer.testnet.chain.robinhood.com',
    explorerApi: true,
    testnet: true,
  },
};

/** Largest block range of one log search. Both public endpoints refuse more than 10,000,000 blocks. */
export const MAX_LOG_RANGE = 9_000_000n;

const env = {
  chainId: Number(process.env.NEXT_PUBLIC_CHAIN_ID || TESTNET_ID),
  rpcUrl: (process.env.NEXT_PUBLIC_RPC_URL || '').trim(),
  explorer: (process.env.NEXT_PUBLIC_EXPLORER_URL || '').trim().replace(/\/+$/, ''),
  deployment: JSON.parse(process.env.QEEP_DEPLOYMENT || 'null') as Deployment | null,
};

const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;
const ETHER = { name: 'Ether', symbol: 'ETH', decimals: 18 };

function known(k: KnownNetwork, d: Deployment): LiveNetwork {
  const rpcUrl = env.rpcUrl || k.rpc;
  const local = isLocalUrl(rpcUrl);
  const explorer = local ? null : env.explorer || k.explorer;
  return {
    chain: defineChain({
      id: env.chainId,
      name: k.chainName,
      nativeCurrency: ETHER,
      // Wallets store this endpoint. A provider URL of the app stays out of it; a local fork must stay local.
      rpcUrls: { default: { http: [local ? rpcUrl : k.rpc] } },
      ...(explorer ? { blockExplorers: { default: { name: 'Blockscout', url: explorer } } } : {}),
      contracts: { multicall3: { address: MULTICALL3 } },
      testnet: k.testnet,
    }),
    name: local ? `${k.name} (local fork)` : k.name,
    rpcUrl,
    explorer,
    explorerApi: k.explorerApi && !local,
    factory: getAddress(d.factory),
    fromBlock: BigInt(d.fromBlock),
  };
}

function localAnvil(d: Deployment): LiveNetwork | null {
  if (!env.rpcUrl) return null;
  const chain = defineChain({ id: 31337, name: 'Anvil', nativeCurrency: ETHER, rpcUrls: { default: { http: [env.rpcUrl] } }, testnet: true });
  return { chain, name: 'Local anvil', rpcUrl: env.rpcUrl, explorer: null, explorerApi: false, factory: getAddress(d.factory), fromBlock: BigInt(d.fromBlock) };
}

/** The network this build talks to, or null when the build has no live network (Demo). */
export const LIVE_NETWORK: LiveNetwork | null = !env.deployment ? null : KNOWN[env.chainId] ? known(KNOWN[env.chainId], env.deployment) : env.chainId === 31337 ? localAnvil(env.deployment) : null;

/** Name of a network in messages, also for networks this build does not use. */
export const networkName = (chainId: number): string => KNOWN[chainId]?.name ?? `chain ${chainId}`;

export const explorerTx = (hash: string): string | null => (LIVE_NETWORK?.explorer ? `${LIVE_NETWORK.explorer}/tx/${hash}` : null);
export const explorerAddress = (a: string): string | null => (LIVE_NETWORK?.explorer ? `${LIVE_NETWORK.explorer}/address/${a}` : null);

/** The live app runs in every build that has a network. Demo builds keep the honest P1 entry. */
export const LIVE_ENABLED: boolean = LIVE_NETWORK !== null;
