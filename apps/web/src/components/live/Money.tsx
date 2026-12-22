'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Address } from 'viem';
import { LIVE_NETWORK } from '@/vault/chain';
import { listQKeys } from '@/vault/qkey-store';
import { readBalances, type AssetBalance } from '@/vault/reads';
import { totalUsd, usdText } from '@/vault/usd';
import { VAULT_READ_EVENT, short } from './kit';
import { VaultName } from './VaultName';

/*
 * USD totals and the "hide amounts" switch. Hiding is a privacy screen for people looking at the display: amounts
 * become stars in lists, totals, alerts, and history, in every tab, until switched back. Forms, request details, and
 * the authorize dialog always show amounts, because the user has to check them before signing.
 */
export const STARS = '******';
const HIDE_KEY = 'qeep:hide-amounts';
const HIDE_EVENT = 'qeep:hide-amounts';
let fallback = false; // used when storage is unavailable

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === '1';
  } catch {
    return fallback;
  }
}
function subscribe(fn: () => void) {
  window.addEventListener(HIDE_EVENT, fn);
  window.addEventListener('storage', fn);
  return () => {
    window.removeEventListener(HIDE_EVENT, fn);
    window.removeEventListener('storage', fn);
  };
}
export const useHidden = () => useSyncExternalStore(subscribe, readHidden, () => false);

function setHidden(v: boolean) {
  fallback = v;
  try {
    localStorage.setItem(HIDE_KEY, v ? '1' : '0');
  } catch {
    /* this tab only */
  }
  window.dispatchEvent(new Event(HIDE_EVENT));
}

export function HideToggle() {
  const hidden = useHidden();
  return (
    <button className="eyebtn" type="button" onClick={() => setHidden(!hidden)} aria-label={hidden ? 'Show amounts' : 'Hide amounts'} data-testid="hide-amounts">
      <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
        <circle cx="12" cy="12" r="3" />
        {hidden && <path d="M4 4l16 16" />}
      </svg>
    </button>
  );
}

/** ETH price, refreshed every minute while shown. undefined: loading, null: unavailable. */
export function useEthUsd(): number | null | undefined {
  const [usd, setUsd] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch('/api/v1/prices', { headers: { accept: 'application/json' } })
        .then(async (r) => (r.ok ? Number((await r.json()).data.ethUsd) : null))
        .catch(() => null)
        .then((v) => live && setUsd((old) => v || old || null));
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return usd;
}

/** The total with its eye button and the note that explains what the number is. */
export function UsdTotal({ balances, label }: { balances: readonly AssetBalance[] | null; label: React.ReactNode }) {
  const price = useEthUsd();
  const hidden = useHidden();
  const t = balances && price ? totalUsd(LIVE_NETWORK!.chain.id, balances, price) : null;
  return (
    <div className="usd" data-testid="usd-total">
      <p className="usd__k">
        <span>{label}</span> <HideToggle />
      </p>
      <p className="usd__v num">{hidden ? STARS : t ? usdText(t.usd) : price === null ? 'No price right now' : '…'}</p>
      <p className="usd__n">
        {LIVE_NETWORK?.chain.testnet !== false ? 'At the mainnet ETH price. Test funds have no real value.' : 'Estimated from the ETH price.'}
        {!!t?.unpriced && ` ${t.unpriced} ${t.unpriced === 1 ? 'asset has' : 'assets have'} no price and ${t.unpriced === 1 ? 'is' : 'are'} not included.`}
      </p>
    </div>
  );
}

/** Vault total inside the wallet menu: the vault on screen, or the first one stored on this device. */
export function MenuVaultTotal({ onNavigate }: { onNavigate: () => void }) {
  const viewed = /^\/app\/v\/\d+\/(0x[0-9a-fA-F]{40})/.exec(usePathname())?.[1] ?? null;
  const [vault, setVault] = useState<string | null>(viewed);
  const [balances, setBalances] = useState<AssetBalance[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const v = viewed ?? (await listQKeys()).filter((k) => k.chainId === LIVE_NETWORK?.chain.id).flatMap((k) => k.vaults)[0];
      if (!v || !live) return;
      setVault(v);
      const b = await readBalances(v as Address);
      if (live) setBalances(b);
    };
    const run = () => void load().catch(() => undefined);
    run();
    window.addEventListener(VAULT_READ_EVENT, run);
    return () => {
      live = false;
      window.removeEventListener(VAULT_READ_EVENT, run);
    };
  }, [viewed]);
  if (!vault) return null;
  return (
    <div className="wbtn__vault">
      <UsdTotal balances={balances} label={<VaultName address={vault} prefix />} />
      <Link className="wbtn__all" href={`/app/v/${LIVE_NETWORK?.chain.id}/${vault.toLowerCase()}/overview`} onClick={onNavigate}>
        View all assets
      </Link>
    </div>
  );
}

/** The address itself is the copy button (`compact` shows it shortened and still copies all of it), with a copy icon that turns into a check. */
export function CopyAddress({ address, compact }: { address: string; compact?: boolean }) {
  const [state, setState] = useState<'' | 'Copied' | 'Press Ctrl or Cmd + C'>('');
  const text = useRef<HTMLSpanElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setState('Copied');
    } catch {
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      setState('Press Ctrl or Cmd + C');
    }
    setTimeout(() => setState(''), 1800);
  }
  return (
    <button className={'copyaddr' + (state === 'Copied' ? ' is-done' : '')} type="button" onClick={copy} aria-label={`Copy address ${address}`} title={compact ? address : 'Copy address'}>
      <span className={compact ? 'num' : 'addr'} ref={text}>
        {compact ? short(address) : address}
      </span>
      <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
        {state === 'Copied' ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : <path d="M9 9h10.5v10.5H9zM15 9V4.5H4.5V15H9" />}
      </svg>
      <span className="copyaddr__s" role="status">
        {state}
      </span>
    </button>
  );
}
