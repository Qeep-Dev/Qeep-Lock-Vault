'use client';

import { useState } from 'react';
import { isAddress, liveStatus } from '@/vault/status';
import { useOnline } from './useOnline';

const PENDING = 'Available after testnet integration.';

/*
 * /app entry (UF-03). Phase 1 has no wallet, chain, or Q-Key storage, so this page says so plainly,
 * keeps the three live options visible but disabled, and offers the demo vault as the working path.
 * Copy marked (new) in USER_FLOWS.md still needs Product Owner approval.
 */
export function AppEntry({ showStates }: { showStates: boolean }) {
  const online = useOnline();
  const status = liveStatus(online);
  const [addr, setAddr] = useState('');
  const [err, setErr] = useState('');
  const [checked, setChecked] = useState(false);

  function onOpen(e: React.FormEvent) {
    e.preventDefault();
    if (!isAddress(addr)) {
      setErr('Enter a vault address: 0x followed by 40 hex characters.');
      setChecked(false);
      return;
    }
    setErr('');
    setChecked(true);
  }

  return (
    <>
      {status.kind === 'offline' && (
        <div className="banner banner--warn" role="status" data-testid="offline-banner">
          <p>Offline. Nothing on this page can reach the network, and every action stays disabled.</p>
        </div>
      )}
      <header className="view__head" style={{ marginBottom: 20 }}>
        <h1 id="viewTitle" tabIndex={-1}>QEEP app</h1>
        <p>Create a vault, open one on this device, or restore a Q-Key from its backup.</p>
      </header>

      <section className="card" aria-labelledby="stT" data-testid="live-status">
        <h2 className="card__title" id="stT">Status</h2>
        <p className="card__sub" style={{ marginBottom: 12 }}>
          <b>Live vault access is not connected in this build.</b> There is no wallet connection, no chain activity, and no
          Q-Key on this page yet. Nothing here can sign or move funds.
        </p>
        <p style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', margin: '0 0 16px' }}>
          <span className={'netchip ' + (status.kind === 'offline' ? 'netchip--bad' : 'netchip--pending')}>
            <i aria-hidden="true" />
            {status.network.name} ({status.kind === 'offline' ? 'offline' : 'pending integration'})
          </span>
        </p>
        <div className="formfoot">
          <a className="btn btn--amber" href="/demo/overview" data-primary>
            Open the demo vault
          </a>
          <a className="btn btn--quiet btn--sm" href="/">
            Back to website
          </a>
        </div>
      </section>

      <div className="page__grid" aria-label="Live vault options">
        <section className="card" aria-labelledby="o1">
          <h2 className="card__title" id="o1">Create a vault</h2>
          <p className="card__sub">Generate a Q-Key on this device, back it up, and deploy a vault.</p>
          <button className="btn btn--line btn--sm" type="button" disabled aria-describedby="o1n">Create a vault</button>
          <p className="field__help" id="o1n">{PENDING}</p>
        </section>
        <section className="card" aria-labelledby="o2">
          <h2 className="card__title" id="o2">Open a vault on this device</h2>
          <p className="card__sub">Vaults whose Q-Key is stored on this device appear here.</p>
          <p className="muted" style={{ margin: '0 0 10px' }}>No vaults on this device.</p>
          <p className="field__help">{PENDING}</p>
        </section>
        <section className="card" aria-labelledby="o3">
          <h2 className="card__title" id="o3">Restore from Q-Key backup</h2>
          <p className="card__sub">Use your encrypted Q-Key backup file and its passphrase.</p>
          <button className="btn btn--line btn--sm" type="button" disabled aria-describedby="o3n">Restore from Q-Key backup</button>
          <p className="field__help" id="o3n">{PENDING}</p>
        </section>
      </div>

      <form className="card" style={{ marginTop: 16 }} onSubmit={onOpen} noValidate aria-labelledby="o4">
        <h2 className="card__title" id="o4">Open by address</h2>
        <p className="card__sub">For Timekeepers, cancel-only holders, and anyone executing a ready request. No Q-Key needed.</p>
        <div className="field">
          <label className="field__label" htmlFor="openAddr">Vault address</label>
          <input
            className="input input--addr"
            id="openAddr"
            autoComplete="off"
            spellCheck={false}
            placeholder="0x followed by 40 hex characters"
            value={addr}
            onChange={(e) => { setAddr(e.target.value); setChecked(false); }}
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? 'openAddrErr' : 'openAddrHelp'}
          />
          {err ? (
            <p className="field__error" id="openAddrErr" role="alert">{err}</p>
          ) : (
            <p className="field__help" id="openAddrHelp">The format is checked here. Reading the vault from the chain comes with testnet integration.</p>
          )}
        </div>
        <div className="formfoot">
          <button className="btn btn--navy btn--sm" type="submit" disabled={!online}>Check address</button>
        </div>
        {checked && (
          <p className="note" role="status" style={{ marginTop: 12 }}>
            The address format is valid. Opening a live vault is {PENDING.toLowerCase()}
          </p>
        )}
      </form>

      {showStates && (
        <p className="small" style={{ marginTop: 24 }}>
          Engineering preview: <a href="/app/states">live UI states, shown as labelled mocks</a>.
        </p>
      )}
    </>
  );
}
