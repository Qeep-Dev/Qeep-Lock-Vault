'use client';

import { useEffect, useState } from 'react';
import { zeroAddress, type Address } from 'viem';
import type { AssetBalance } from '@/vault/reads';
import { parseAmount } from './kit';
import { LIVE_NETWORK } from '@/vault/chain';

/*
 * Notifications (UF-19, DR-26, DR-44). Creating a subscription returns a one-time Telegram start link; the first
 * chat that opens it (private chat or a group) becomes the target. The management token stays in this browser
 * (localStorage) so "Stop notifications" can delete the subscription later. No wallet or Q-Key is involved.
 */
interface Created {
  id: string;
  startLink: string;
  startGroupLink: string;
  startLinkExpiresAt: string;
  managementToken: string;
}

const keyFor = (vault: Address) => `qeep:sub:${LIVE_NETWORK?.chain.id}:${vault.toLowerCase()}`;

export function Notifications({ vault, assets }: { vault: Address; assets: AssetBalance[] }) {
  const [saved, setSaved] = useState<Created | null>(null);
  const [all, setAll] = useState(true);
  const [newDest, setNewDest] = useState(true);
  const [big, setBig] = useState(false);
  const [bigAsset, setBigAsset] = useState<Address>(zeroAddress);
  const [bigAmount, setBigAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!saved) return;
    const ms = new Date(saved.startLinkExpiresAt).getTime() - Date.now();
    if (ms <= 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the start link already expired
      setExpired(true);
      return;
    }
    setExpired(false);
    const t = setTimeout(() => setExpired(true), ms);
    return () => clearTimeout(t);
  }, [saved]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(keyFor(vault));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved subscription
      if (raw) setSaved(JSON.parse(raw));
    } catch {
      /* storage unavailable */
    }
  }, [vault]);

  async function create() {
    if (!all && !newDest && !big) return setErr('Choose at least one rule.');
    // "Every withdrawal request" already covers large ones, so the other rules matter only without it.
    let amountAbove: Record<string, string> | null = null;
    if (big) {
      const t = assets.find((x) => x.asset === bigAsset) ?? assets[0];
      const v = parseAmount(bigAmount, t.decimals);
      if (!v || v <= 0n) return setErr('Enter an amount greater than zero.');
      amountAbove = { [t.asset.toLowerCase()]: v.toString() };
    }
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/v1/subscriptions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chainId: LIVE_NETWORK?.chain.id, vault: vault.toLowerCase(), channel: 'telegram', rules: { ...(all ? { all: true } : {}), ...(newDest ? { newDestination: true } : {}), ...(amountAbove ? { amountAbove } : {}) } }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setErr(body?.error?.message ?? 'Notifications are not available right now.');
        return;
      }
      const c = body.data as Created;
      localStorage.setItem(keyFor(vault), JSON.stringify(c));
      setSaved(c);
    } catch {
      setErr('The network did not answer. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!saved) return;
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(`/api/v1/subscriptions/${saved.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${saved.managementToken}` } });
      if (res.status !== 204 && res.status !== 404) {
        setErr('Could not stop notifications. Try again.');
        return;
      }
      localStorage.removeItem(keyFor(vault));
      setSaved(null);
    } finally {
      setBusy(false);
    }
  }


  return (
    <section className="card" id="notifications" aria-labelledby="ntT" style={{ marginTop: 16 }} data-testid="notifications">
      <h2 className="card__title" id="ntT">
        Telegram notifications
      </h2>
      <p className="card__sub">Get a Telegram message when a withdrawal is requested from this vault, so you or a Timekeeper can react during the Drip.</p>
      {!saved ? (
        <>
          <div className="choices">
            <label className={'choice' + (all ? ' is-on' : '')}>
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              <span className="choice__t">Every withdrawal request</span>
            </label>
            <label className={'choice' + (newDest ? ' is-on' : '')}>
              <input type="checkbox" checked={newDest} onChange={(e) => setNewDest(e.target.checked)} />
              <span className="choice__t">Requests to a destination this vault has not used before</span>
            </label>
            <label className={'choice' + (big ? ' is-on' : '')}>
              <input
                type="checkbox"
                checked={big}
                onChange={(e) => {
                  setBig(e.target.checked);
                  if (e.target.checked) setAll(false);
                }}
              />
              <span className="choice__t">Requests above an amount</span>
            </label>
          </div>
          {big && (
            <div className="amtrule">
              <div className="field">
                <label className="field__label" htmlFor="ruleAsset">
                  Asset
                </label>
                <select className="input" id="ruleAsset" value={bigAsset} onChange={(e) => setBigAsset(e.target.value as Address)}>
                  {assets.map((a) => (
                    <option key={a.asset} value={a.asset}>
                      {a.symbol}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="ruleAmount">
                  Notify above
                </label>
                <input className="input" id="ruleAmount" inputMode="decimal" autoComplete="off" value={bigAmount} onChange={(e) => setBigAmount(e.target.value)} />
              </div>
            </div>
          )}
          {all && (newDest || big) && <p className="field__help">You get one message per request. “Every withdrawal request” already includes the others.</p>}
          <div className="formfoot">
            <button className="btn btn--navy btn--sm" type="button" onClick={create} disabled={busy}>
              {busy ? 'Connecting…' : 'Connect Telegram'}
            </button>
          </div>
        </>
      ) : (
        <>
          {!expired ? (
            <>
              <p>Open one of these links within the next minutes to finish. The link works once.</p>
              <div className="formfoot" style={{ justifyContent: 'flex-start' }}>
                <a className="btn btn--amber btn--sm" href={saved.startLink} target="_blank" rel="noreferrer">
                  Open in Telegram
                </a>
                <a className="btn btn--line btn--sm" href={saved.startGroupLink} target="_blank" rel="noreferrer">
                  Add to a Telegram group
                </a>
              </div>
            </>
          ) : (
            <p>Notifications are set up for this vault from this browser. If you never opened the Telegram link, stop and connect again.</p>
          )}
          <div className="formfoot" style={{ justifyContent: 'flex-start' }}>
            <button className="btn btn--quiet btn--sm" type="button" onClick={stop} disabled={busy}>
              Stop notifications
            </button>
          </div>
        </>
      )}
      {err && (
        <p className="field__error" role="alert">
          {err}
        </p>
      )}
    </section>
  );
}
