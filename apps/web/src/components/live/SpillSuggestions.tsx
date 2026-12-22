'use client';

import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { MAX_ASSETS } from '@qeep/sdk';
import { fetchUnlistedTokens, type AssetBalance, type VaultSnapshot } from '@/vault/reads';
import type { AuthorizeRequest } from './AuthorizeDialog';
import { fmtAmount } from './kit';
import { STARS, useHidden } from './Money';

const REFRESH_MS = 60_000;
const keyFor = (s: VaultSnapshot) => `qeep:spill-dismissed:${s.chainId}:${s.address.toLowerCase()}`;

export const addAssetRequest = (t: Address, m: { symbol: string; decimals: number }): AuthorizeRequest => ({
  intent: { type: 'addAsset', token: t },
  title: 'Add an asset to Spill',
  rows: [
    { k: 'Token', v: <span className="addr">{t}</span> },
    { k: 'Symbol', v: `${m.symbol} (${m.decimals} decimals)` },
    { k: 'Takes effect', v: 'Immediately' },
  ],
  label: `Asset added: ${m.symbol}`,
});

/** "Add to Spill" suggestion for tokens the vault holds outside its registry (UF-20). */
export function SpillSuggestions({ snap, qkActive, ask }: { snap: VaultSnapshot; qkActive: boolean; ask: (r: AuthorizeRequest) => void }) {
  const amountsHidden = useHidden();
  const [tokens, setTokens] = useState<AssetBalance[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const listed = snap.config.assets.join().toLowerCase();
  const { address } = snap;
  const key = keyFor(snap);
  useEffect(() => {
    let live = true;
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore dismissed tokens
      setHidden(JSON.parse(localStorage.getItem(key) ?? '[]'));
    } catch {
      /* storage unavailable */
    }
    const load = () =>
      fetchUnlistedTokens(address, listed.split(','))
        .then((t) => live && setTokens(t))
        .catch(() => undefined);
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [address, listed, key]);

  const show = tokens.filter((t) => !hidden.includes(t.asset.toLowerCase()) && !listed.includes(t.asset.toLowerCase())).slice(0, 3);
  if (!show.length || snap.config.assets.length >= MAX_ASSETS) return null;
  function dismiss(a: string) {
    const next = [...hidden, a.toLowerCase()].slice(-100);
    setHidden(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* hidden for this visit only */
    }
  }
  return (
    <section className="card" style={{ marginTop: 16 }} aria-labelledby="ssT" data-testid="spill-suggestions">
      <h2 className="card__title" id="ssT">
        Not covered by Emergency Spill
      </h2>
      <p className="card__sub">This vault holds tokens that Spill would leave behind. Anyone can send a token with any name, so add only a token whose address you recognize.</p>
      <ul className="roles">
        {show.map((t) => (
          <li className="role" key={t.asset}>
            <div className="role__who">
              <div>
                <b>
                  {amountsHidden ? STARS : fmtAmount(t.amount, t.decimals)} {t.symbol}
                </b>
                <p className="addr">{t.asset}</p>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button className="btn btn--navy btn--sm" type="button" disabled={!qkActive} onClick={() => ask(addAssetRequest(t.asset, t))}>
                Add to Spill
              </button>
              <button className="btn btn--quiet btn--sm" type="button" onClick={() => dismiss(t.asset)}>
                Ignore
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
