'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LIVE_NETWORK } from '@/vault/chain';
import { listQKeys, type StoredQKey } from '@/vault/qkey-store';
import { explainError } from '@/vault/errors';
import { assertQeepVault } from '@/vault/reads';
import { APPROVED } from './copy';
import { NetworkBanners, checkAddress, short } from './kit';
import { Loader } from './Loader';
import { VaultName } from './VaultName';
import { useOnline } from './useOnline';

export const vaultHref = (address: string, view = 'overview') => `/app/v/${LIVE_NETWORK?.chain.id}/${address.toLowerCase()}/${view}`;

/** /app in a live environment (UF-03, UF-05): local vaults, create, restore, open by address. */
export function LiveHome() {
  const router = useRouter();
  const online = useOnline();
  const [keys, setKeys] = useState<StoredQKey[] | null>(null);
  const [storeError, setStoreError] = useState(false);
  const [addr, setAddr] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listQKeys()
      .then((all) => setKeys(all.filter((k) => k.chainId === LIVE_NETWORK?.chain.id)))
      .catch(() => setStoreError(true));
  }, []);

  async function onOpen(e: React.FormEvent) {
    e.preventDefault();
    const a = checkAddress(addr);
    if (!a) return setErr('Enter a vault address: 0x followed by 40 hex characters.');
    setErr('');
    setBusy(true);
    try {
      await assertQeepVault(a);
      router.push(vaultHref(a));
    } catch (x) {
      setErr(explainError(x));
    } finally {
      setBusy(false);
    }
  }

  // During a rotation one vault has two Q-Keys on this device; show it once.
  const vaults = [...new Set((keys ?? []).flatMap((k) => k.vaults.map((v) => v.toLowerCase())))].map((v) => {
    const ks = keys!.filter((k) => k.vaults.some((x) => x.toLowerCase() === v));
    return { v, note: ks.every((k) => k.status === 'archived') ? 'Old Q-Key (rotated)' : ks.some((k) => k.status === 'rotating') ? 'Q-Key stored on this device, new Q-Key prepared' : 'Q-Key stored on this device' };
  });
  const drafts = (keys ?? []).filter((k) => k.status === 'not-deployed' || k.status === 'deploying');

  return (
    <>
      <NetworkBanners />
      <header className="view__head" style={{ marginBottom: 20 }}>
        <h1 id="viewTitle" tabIndex={-1}>
          QEEP app
        </h1>
        <p>Create a vault, open one on this device, or restore a Q-Key from its backup. {LIVE_NETWORK?.chain.testnet ? 'This is a testnet: use test funds only.' : 'This is a beta: start with a small amount.'}</p>
      </header>

      <section className="card" aria-labelledby="localT" data-testid="local-vaults">
        <h2 className="card__title" id="localT">
          Open a vault on this device
        </h2>
        <p className="card__sub">Vaults whose Q-Key is stored on this device appear here. {APPROVED.oneDevice}</p>
        {storeError && <p className="field__error">This browser is blocking storage, so it cannot keep a Q-Key. Leave private browsing or allow site storage, then reload the page.</p>}
        {!keys && !storeError && <Loader size="card" title="Looking for vaults on this device" />}
        {keys && !vaults.length && !drafts.length && <p className="muted">No vaults on this device.</p>}
        {vaults.length > 0 && (
          <ul className="roles" aria-label="Vaults on this device">
            {vaults.map(({ v, note }) => (
              <li className="role" key={v}>
                <div className="role__who">
                  <div>
                    <b>
                      <VaultName address={v} />
                    </b>
                    <p>
                      <span className="num">{short(v)}</span> · {note}
                    </p>
                  </div>
                </div>
                <a className="btn btn--navy btn--sm" href={vaultHref(v)}>
                  Open
                </a>
              </li>
            ))}
          </ul>
        )}
        {drafts.map((k) => (
          <p className="note" key={k.id} style={{ marginTop: 10 }}>
            <b>Not deployed.</b> A Q-Key created on {new Date(k.createdAt).toLocaleDateString('en-GB')} has no vault yet.{' '}
            <a href={`/app/setup?resume=${encodeURIComponent(k.id)}`}>Resume setup</a>
          </p>
        ))}
      </section>

      <div className="page__grid" aria-label="Live vault options">
        <section className="card" aria-labelledby="o1">
          <h2 className="card__title" id="o1">
            Create a vault
          </h2>
          <p className="card__sub">Generate a Q-Key on this device, back it up, and deploy a vault.</p>
          <a className="btn btn--amber btn--sm" href="/app/setup" data-primary>
            Create a vault
          </a>
        </section>
        <section className="card" aria-labelledby="o3">
          <h2 className="card__title" id="o3">
            Restore from Q-Key backup
          </h2>
          <p className="card__sub">Use your encrypted Q-Key backup file and its passphrase.</p>
          <a className="btn btn--line btn--sm" href="/app/restore">
            Restore from Q-Key backup
          </a>
        </section>
      </div>

      <form className="card" style={{ marginTop: 16 }} onSubmit={onOpen} noValidate aria-labelledby="o4">
        <h2 className="card__title" id="o4">
          Open by address
        </h2>
        <p className="card__sub">For Timekeepers, cancel-only holders, and anyone executing a ready request. No Q-Key needed.</p>
        <div className="field">
          <label className="field__label" htmlFor="openAddr">
            Vault address
          </label>
          <input
            className="input input--addr"
            id="openAddr"
            autoComplete="off"
            spellCheck={false}
            placeholder="0x followed by 40 hex characters"
            value={addr}
            onChange={(e) => setAddr(e.target.value)}
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? 'openAddrErr' : undefined}
          />
          {err && (
            <p className="field__error" id="openAddrErr" role="alert">
              {err}
            </p>
          )}
        </div>
        <div className="formfoot">
          <button className="btn btn--navy btn--sm" type="submit" disabled={!online || busy}>
            {busy ? 'Checking…' : 'Open vault'}
          </button>
        </div>
      </form>
    </>
  );
}
