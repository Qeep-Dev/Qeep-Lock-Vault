'use client';

import { useState } from 'react';
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi';
import { LIVE_NETWORK } from '@/vault/chain';
import { short } from './kit';

/**
 * Network chip and wallet connection (DR-68, XS-01). The wallet pays gas and sends role transactions
 * (execute, cancel-only, Timekeeper). It never sees the Q-Key.
 */
export function WalletBar() {
  const { address, isConnected, chainId, connector } = useAccount();
  const { connectors, connect, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const [open, setOpen] = useState(false);
  if (!LIVE_NETWORK) return null;
  const wrong = isConnected && chainId !== LIVE_NETWORK.chain.id;

  // Deduplicate: EIP-6963 discovery can list the same wallet as the generic injected connector.
  const seen = new Set<string>();
  const list = connectors.filter((c) => {
    const k = c.name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  return (
    <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }} data-testid="wallet-bar">
      <p style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', margin: 0 }}>
        <span className={'netchip ' + (wrong ? 'netchip--bad' : '')} data-testid="network-chip">
          <i aria-hidden="true" style={wrong ? undefined : { background: 'var(--green, #1F7A4D)' }} />
          {LIVE_NETWORK.name}
          {wrong ? ': wrong network in wallet' : ''}
        </span>
        {isConnected && address && (
          <span className="netchip" title={address}>
            Wallet <span className="num">{short(address)}</span>
            {connector ? <span className="soft"> · {connector.name}</span> : null}
          </span>
        )}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {wrong && (
          <button className="btn btn--amber btn--sm" type="button" disabled={switching} onClick={() => switchChain({ chainId: LIVE_NETWORK!.chain.id })}>
            {switching ? 'Switching…' : `Switch to ${LIVE_NETWORK.name}`}
          </button>
        )}
        {isConnected ? (
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => disconnect()}>
            Disconnect
          </button>
        ) : (
          <button className="btn btn--navy btn--sm" type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="connect-wallet">
            Connect wallet
          </button>
        )}
      </div>
      {!isConnected && open && (
        <div style={{ flexBasis: '100%' }}>
          <p className="card__sub" style={{ marginBottom: 10 }}>
            The wallet pays gas and sends role transactions. Your Q-Key stays in this browser and never reaches the wallet.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {list.map((c) => (
              <button
                key={c.uid}
                className="btn btn--line btn--sm"
                type="button"
                disabled={isPending}
                onClick={() => connect({ connector: c, chainId: LIVE_NETWORK!.chain.id }, { onSuccess: () => setOpen(false) })}
              >
                {c.name === 'Injected' ? 'Browser wallet' : c.name}
              </button>
            ))}
          </div>
          {error && (
            <p className="field__error" role="alert" style={{ marginTop: 8 }}>
              {/rejected/i.test(error.message) ? 'You rejected the connection in your wallet.' : error.message.split('\n')[0]}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
