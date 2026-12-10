'use client';

import { useState } from 'react';
import { isAddress, liveStatus } from '@/vault/status';
import { APPROVED, REVIEW } from './copy';
import { useOnline } from './useOnline';

/*
 * /app entry (UF-03). Phase 1 has no wallet, chain, or Q-Key storage, so this page says so plainly,
 * keeps the three live options visible but disabled, and offers the demo as the working path.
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
      setErr(REVIEW.addressError);
      setChecked(false);
      return;
    }
    setErr('');
    setChecked(true);
  }

  const soon = (id: string) => <p className="field__help" id={id}>{APPROVED.comingToTestnet}</p>;

  return (
    <>
      {status.kind === 'offline' && (
        <div className="banner banner--warn" role="status" data-testid="offline-banner">
          <p>{REVIEW.offline}</p>
        </div>
      )}
      <header className="view__head" style={{ marginBottom: 20 }}>
        <h1 id="viewTitle" tabIndex={-1}>{REVIEW.entryTitle}</h1>
        <p>{REVIEW.entryLede}</p>
      </header>

      <section className="card" aria-labelledby="stT" data-testid="live-status">
        <h2 className="card__title" id="stT">{APPROVED.entryStatus}</h2>
        <p className="card__sub" style={{ marginBottom: 12 }}>{REVIEW.entryDetail}</p>
        <p style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', margin: '0 0 16px' }}>
          <span className={'netchip ' + (status.kind === 'offline' ? 'netchip--bad' : 'netchip--pending')}>
            <i aria-hidden="true" />
            {status.network.name}: {status.kind === 'offline' ? 'offline' : APPROVED.comingToTestnet}
          </span>
        </p>
        <div className="formfoot">
          <a className="btn btn--amber" href="/demo/overview" data-primary>{APPROVED.tryDemo}</a>
          <a className="btn btn--quiet btn--sm" href="/">Back to website</a>
        </div>
      </section>

      <div className="page__grid" aria-label="Live vault options">
        <section className="card" aria-labelledby="o1">
          <h2 className="card__title" id="o1">{REVIEW.createTitle}</h2>
          <p className="card__sub">{REVIEW.createBody}</p>
          <button className="btn btn--line btn--sm" type="button" disabled aria-describedby="o1n">{REVIEW.createTitle}</button>
          {soon('o1n')}
        </section>
        <section className="card" aria-labelledby="o2">
          <h2 className="card__title" id="o2">{REVIEW.openLocalTitle}</h2>
          <p className="card__sub">{REVIEW.openLocalBody}</p>
          <p className="muted" style={{ margin: '0 0 10px' }}>{REVIEW.noLocalVaults}</p>
          {soon('o2n')}
        </section>
        <section className="card" aria-labelledby="o3">
          <h2 className="card__title" id="o3">{REVIEW.restoreTitle}</h2>
          <p className="card__sub">{REVIEW.restoreBody}</p>
          <button className="btn btn--line btn--sm" type="button" disabled aria-describedby="o3n">{REVIEW.restoreTitle}</button>
          {soon('o3n')}
        </section>
      </div>

      <form className="card" style={{ marginTop: 16 }} onSubmit={onOpen} noValidate aria-labelledby="o4">
        <h2 className="card__title" id="o4">{REVIEW.openByAddressTitle}</h2>
        <p className="card__sub">{REVIEW.openByAddressBody}</p>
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
            <p className="field__help" id="openAddrHelp">{REVIEW.openByAddressHelp}</p>
          )}
        </div>
        <div className="formfoot">
          <button className="btn btn--navy btn--sm" type="submit" disabled={!online}>Check address</button>
        </div>
        {checked && (
          <p className="note" role="status" style={{ marginTop: 12 }}>
            {REVIEW.openByAddressValid} {APPROVED.comingToTestnet}
          </p>
        )}
      </form>

      {showStates && (
        <p className="small" style={{ marginTop: 24 }}>
          <a href="/app/states">{REVIEW.statesLink}</a>
        </p>
      )}
    </>
  );
}
