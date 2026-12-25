import { describe, expect, it } from 'vitest';
import { resolveDeployment } from './deployment';

const F = '0x' + '11'.repeat(20);
const G = '0x' + '22'.repeat(20);
const records = (id: number) => (id === 4663 || id === 46630 ? { chainId: id, factory: F, indexerStartBlock: id } : null);
const none = () => null;
const main = { NEXT_PUBLIC_QEEP_ENV: 'mainnet', NEXT_PUBLIC_CHAIN_ID: '4663' };

describe('resolveDeployment', () => {
  it('reads the record of the build chain', () => {
    expect(resolveDeployment(main, records)).toEqual({ factory: F, fromBlock: 4663 });
    expect(resolveDeployment({ NEXT_PUBLIC_QEEP_ENV: 'testnet' }, records)).toEqual({ factory: F, fromBlock: 46630 });
    expect(resolveDeployment({ NEXT_PUBLIC_QEEP_ENV: 'demo' }, records)).toBeNull();
    expect(resolveDeployment({}, records)).toBeNull();
  });

  it('stops a mainnet build with testnet values', () => {
    for (const bad of [
      { NEXT_PUBLIC_CHAIN_ID: '46630' },
      { NEXT_PUBLIC_CHAIN_ID: '' },
      { NEXT_PUBLIC_RPC_URL: 'https://rpc.testnet.chain.robinhood.com' },
      { NEXT_PUBLIC_EXPLORER_URL: 'https://explorer.testnet.chain.robinhood.com' },
      { API_CHAIN_IDS: '46630' },
      { API_CHAIN_IDS: '4663,46630' },
      { NEXT_PUBLIC_FACTORY_ADDRESS: G },
      { NEXT_PUBLIC_FACTORY_ADDRESS: G, NEXT_PUBLIC_RPC_URL: 'https://localhost.example.com' },
    ])
      expect(() => resolveDeployment({ ...main, ...bad }, records), JSON.stringify(bad)).toThrow(/Mainnet build stopped/);
    expect(() => resolveDeployment(main, none)).toThrow(/deployments\/4663\.json is missing/);
  });

  it('stops a testnet build on the mainnet chain', () => {
    expect(() => resolveDeployment({ NEXT_PUBLIC_QEEP_ENV: 'testnet', NEXT_PUBLIC_CHAIN_ID: '4663' }, records)).toThrow(/Testnet build stopped/);
  });

  it('accepts another factory only on a local node', () => {
    const fork = { ...main, NEXT_PUBLIC_RPC_URL: 'http://127.0.0.1:8549', NEXT_PUBLIC_FACTORY_ADDRESS: G, NEXT_PUBLIC_FACTORY_BLOCK: '7' };
    expect(resolveDeployment(fork, none)).toEqual({ factory: G, fromBlock: 7 });
    expect(resolveDeployment({ NEXT_PUBLIC_QEEP_ENV: 'dev', NEXT_PUBLIC_CHAIN_ID: '31337', NEXT_PUBLIC_FACTORY_ADDRESS: G }, none)).toEqual({ factory: G, fromBlock: 0 });
    expect(resolveDeployment({ NEXT_PUBLIC_QEEP_ENV: 'dev', NEXT_PUBLIC_CHAIN_ID: '31337' }, none)).toBeNull();
  });
});
