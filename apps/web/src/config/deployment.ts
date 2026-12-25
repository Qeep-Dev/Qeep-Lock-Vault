/*
 * Build-time network check (next.config.ts). It picks the factory of this build from deployments/<chainId>.json and
 * stops the build when the environment mixes testnet and mainnet values. Only the record of the build's own chain
 * reaches the bundle.
 */
export const MAINNET_ID = 4663;
export const TESTNET_ID = 46630;

export interface Deployment {
  factory: string;
  /** First block the factory could have emitted VaultCreated in. */
  fromBlock: number;
}

type Env = Record<string, string | undefined>;
type ReadRecord = (chainId: number) => { chainId: number; factory: string; indexerStartBlock: number } | null;

const isAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);

export function resolveDeployment(env: Env, readRecord: ReadRecord): Deployment | null {
  const v = (name: string) => (env[name] || '').trim();
  const mode = v('NEXT_PUBLIC_QEEP_ENV');
  if (mode !== 'mainnet' && mode !== 'testnet' && mode !== 'dev') return null;
  const chainId = Number(v('NEXT_PUBLIC_CHAIN_ID') || (mode === 'mainnet' ? NaN : TESTNET_ID));

  if (mode === 'mainnet') {
    const bad = (why: string): never => {
      throw new Error(`Mainnet build stopped: ${why}`);
    };
    if (chainId !== MAINNET_ID) bad(`NEXT_PUBLIC_CHAIN_ID must be ${MAINNET_ID}.`);
    for (const name of ['NEXT_PUBLIC_RPC_URL', 'NEXT_PUBLIC_EXPLORER_URL', 'NEXT_PUBLIC_SITE_URL'])
      if (/testnet|46630/i.test(v(name))) bad(`${name} points to testnet.`);
    if (v('API_CHAIN_IDS') && v('API_CHAIN_IDS') !== String(MAINNET_ID)) bad(`API_CHAIN_IDS must be ${MAINNET_ID}.`);
  }
  if (mode === 'testnet' && chainId !== TESTNET_ID) throw new Error(`Testnet build stopped: NEXT_PUBLIC_CHAIN_ID must be ${TESTNET_ID}.`);

  const record = readRecord(chainId);
  if (record && record.chainId !== chainId) throw new Error(`deployments/${chainId}.json belongs to chain ${record.chainId}.`);
  const factory = v('NEXT_PUBLIC_FACTORY_ADDRESS');
  if (factory && !isAddress(factory)) throw new Error('NEXT_PUBLIC_FACTORY_ADDRESS is not an address.');
  if (factory && factory.toLowerCase() !== record?.factory.toLowerCase()) {
    // Another factory is for local nodes only, so a wrong value can never send users to a foreign contract.
    if (mode === 'mainnet' && !isLocalUrl(v('NEXT_PUBLIC_RPC_URL')))
      throw new Error('Mainnet build stopped: NEXT_PUBLIC_FACTORY_ADDRESS differs from deployments/4663.json.');
    return { factory, fromBlock: Number(v('NEXT_PUBLIC_FACTORY_BLOCK') || 0) };
  }
  if (record) return { factory: record.factory, fromBlock: record.indexerStartBlock };
  if (mode === 'dev') return null;
  throw new Error(`deployments/${chainId}.json is missing. Deploy the factory first, or use a demo build.`);
}

/** A node on this computer, for example an anvil fork. */
export function isLocalUrl(url: string): boolean {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}
