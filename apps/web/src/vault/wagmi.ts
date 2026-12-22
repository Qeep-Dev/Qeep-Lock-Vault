/*
 * Wallet connection (DR-68): the injected connector (MetaMask, Rabby, other browser wallets) plus WalletConnect for
 * mobile wallets when NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID is set. The wallet only pays gas and sends ECDSA-role
 * transactions; vault authorization stays with the Q-Key in this browser, so a wallet never sees the Q-Key.
 *
 * Reads go through the app's own RPC transport, never through the wallet, so they keep working on the wrong
 * network (XS-01).
 */
import { createPublicClient, http, type PublicClient } from 'viem';
import { createConfig, type Config } from 'wagmi';
import { injected, walletConnect } from 'wagmi/connectors';
import { LIVE_NETWORK, type LiveNetwork } from './chain';

const WC_PROJECT_ID = (process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || '').trim();

let browserConfig: Config | null = null;

/**
 * One config per browser tab (WalletConnect Core must be initialized once). On the server the config has only the
 * injected connector: WalletConnect touches IndexedDB and must never run during prerender.
 */
export function makeWagmiConfig(net: LiveNetwork): Config {
  const browser = typeof window !== 'undefined';
  if (browser && browserConfig) return browserConfig;
  const origin = browser ? window.location.origin : 'http://localhost:3000';
  const config = createConfig({
    chains: [net.chain],
    ssr: true,
    multiInjectedProviderDiscovery: true,
    connectors: [
      injected(),
      ...(WC_PROJECT_ID && browser
        ? [
            walletConnect({
              projectId: WC_PROJECT_ID,
              showQrModal: true,
              metadata: { name: 'QEEP', description: 'QEEP vault', url: origin, icons: [`${origin}/icon.svg`] },
            }),
          ]
        : []),
    ],
    transports: { [net.chain.id]: http(net.rpcUrl, { batch: true }) },
  });
  if (browser) browserConfig = config;
  return config;
}

let reader: PublicClient | null = null;

/** Public client on the app's RPC. Multicall batching is used where the chain has Multicall3. */
export function readClient(): PublicClient {
  if (!LIVE_NETWORK) throw new Error('This build has no live network');
  reader ??= createPublicClient({
    chain: LIVE_NETWORK.chain,
    transport: http(LIVE_NETWORK.rpcUrl, { batch: !LIVE_NETWORK.chain.contracts?.multicall3, retryCount: 3 }),
    batch: { multicall: !!LIVE_NETWORK.chain.contracts?.multicall3 },
  }) as PublicClient;
  return reader;
}
