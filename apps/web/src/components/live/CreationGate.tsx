'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccount } from 'wagmi';
import { explainRead, type ReadProblem } from '@/vault/errors';
import { readCreationRules, type CreationRules } from '@/vault/reads';
import { Loader } from './Loader';
import { RpcError } from './kit';
import { openWalletPicker } from './WalletButton';

/**
 * Asks the factory whether this wallet may create a vault before the user makes a Q-Key and its backup (DR-20). Once
 * open it stays open: a wallet change must not throw away a Q-Key in progress, and the contract checks again anyway.
 */
export function CreationGate({ children }: { children: React.ReactNode }) {
  const { address } = useAccount();
  const [rules, setRules] = useState<(CreationRules & { wallet: string | undefined }) | null>(null);
  const [problem, setProblem] = useState<ReadProblem | null>(null);
  const [passed, setPassed] = useState(false);

  const latest = useRef(0);
  const load = useCallback(async () => {
    const n = ++latest.current; // a late answer for the previous wallet must not replace this one
    try {
      const r = await readCreationRules(address);
      if (n !== latest.current) return;
      setRules({ ...r, wallet: address });
      setProblem(null);
      if (!r.gate || r.allowed) setPassed(true);
    } catch (e) {
      if (n !== latest.current) return;
      setProblem({ ...explainRead(e), title: 'We can’t check if vault creation is open', message: 'Check your internet connection, then try again.', retry: true });
    }
  }, [address]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the rules come from the chain
    if (!passed) void load();
  }, [load, passed]);

  if (passed) return children;
  if (problem) return <RpcError problem={problem} onRetry={load} />;
  // Rules read for another wallet say nothing about this one.
  if (!rules || rules.wallet !== address) return <Loader size="card" title="Checking if vault creation is open" />;
  return (
    <section className="card" aria-labelledby="gateT" data-testid="creation-gate">
      <h2 className="card__title" id="gateT">
        {address ? 'Vault creation is not open to everyone yet' : 'Connect your wallet to create a vault'}
      </h2>
      <p className="card__sub">
        {address ? 'This wallet is not on the beta list, so it cannot create a vault right now.' : 'Only wallets on the beta list can create a vault right now. Connect yours to check.'} You can still open or restore a vault.
      </p>
      <div className="formfoot">
        <a className={'btn btn--sm ' + (address ? 'btn--navy' : 'btn--quiet')} href="/app">
          All vaults
        </a>
        {!address && (
          <button className="btn btn--navy btn--sm" type="button" aria-haspopup="dialog" onClick={(e) => openWalletPicker(e.currentTarget)}>
            Connect wallet
          </button>
        )}
      </div>
    </section>
  );
}
