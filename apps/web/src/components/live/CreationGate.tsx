'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAccount } from 'wagmi';
import { explainRead, type ReadProblem } from '@/vault/errors';
import { readCreationRules, type CreationRules } from '@/vault/reads';
import { Loader } from './Loader';
import { RpcError } from './kit';

/**
 * Asks the factory whether this wallet may create a vault before the user makes a Q-Key and its backup (DR-20). Once
 * open it stays open: a wallet change must not throw away a Q-Key in progress, and the contract checks again anyway.
 */
export function CreationGate({ children }: { children: React.ReactNode }) {
  const { address } = useAccount();
  const [rules, setRules] = useState<CreationRules | null>(null);
  const [problem, setProblem] = useState<ReadProblem | null>(null);
  const [passed, setPassed] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await readCreationRules(address);
      setRules(r);
      setProblem(null);
      if (!r.gate || r.allowed) setPassed(true);
    } catch (e) {
      setProblem({ ...explainRead(e), title: 'We can’t check if vault creation is open', message: 'Check your internet connection, then try again.', retry: true });
    }
  }, [address]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the rules come from the chain
    if (!passed) void load();
  }, [load, passed]);

  if (passed) return children;
  if (problem) return <RpcError problem={problem} onRetry={load} />;
  if (!rules) return <Loader size="card" title="Checking if vault creation is open" />;
  return (
    <section className="card" aria-labelledby="gateT" data-testid="creation-gate">
      <h2 className="card__title" id="gateT">
        Vault creation is not open to everyone yet
      </h2>
      <p className="card__sub">
        {address ? 'This wallet is not on the beta list, so it cannot create a vault right now.' : 'Only wallets on the beta list can create a vault right now. If yours is on it, connect it at the top right.'} You can still open or restore a vault.
      </p>
      <div className="formfoot">
        <a className="btn btn--navy btn--sm" href="/app">
          All vaults
        </a>
      </div>
    </section>
  );
}
