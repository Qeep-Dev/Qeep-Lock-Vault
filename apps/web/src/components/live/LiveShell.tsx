'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Sprite } from '@/components/qeep/Sprite';
import { LIVE_NETWORK } from '@/vault/chain';
import { listQKeys } from '@/vault/qkey-store';
import { useVaultName } from '@/vault/names';
import { fetchStatus, type ApiStatus } from '@/vault/reads';
import { useOnline } from './useOnline';
import { short } from './kit';
import { AlertsBell } from './Alerts';
import { VaultName } from './VaultName';
import { WalletButton } from './WalletButton';

/*
 * Live app shell, the same two-mode layout as the approved prototype's app (qeep-v2x1.html, `#app`), built as React
 * on the same classes (DR-09):
 *   - wider than 860 px: `.side` sidebar (wordmark, vault chip, menu) and a top row with the wallet button;
 *   - 860 px and below (phones and the installed PWA): `.apptop` with the wordmark and the wallet button, and the
 *     `.tabbar` fixed at the bottom with the menu.
 * The wordmark leads back to the website, so there is no separate "Back to website" control.
 */
export type ShellView = 'vaults' | 'setup' | 'restore' | 'overview' | 'deposit' | 'withdrawals' | 'security';

interface Item {
  id: ShellView;
  href: string;
  label: string;
  icon: string;
}

function Ic({ id }: { id: string }) {
  return (
    <svg className="ic" aria-hidden="true">
      <use href={`#${id}`} />
    </svg>
  );
}

function Wordmark() {
  return (
    <a className="wordmark" href="/" aria-label="QEEP, back to website">
      <svg className="wordmark__glyph" viewBox="0 0 32 38" aria-hidden="true">
        <path d="M9.4 15.5v-5a6.6 6.6 0 0 1 13.2 0v5" fill="none" stroke="currentColor" strokeWidth="4.2" />
        <circle cx="16" cy="24.4" r="9" fill="none" stroke="currentColor" strokeWidth="6.4" />
        <path d="m18.8 26.8 6.2 7" stroke="#F4B544" strokeWidth="5.4" strokeLinecap="round" />
      </svg>{' '}
      <span>QEEP</span>
    </a>
  );
}

export function LiveShell({ view, vault, children }: { view: ShellView; vault?: string; children: React.ReactNode }) {
  const name = useVaultName(vault);
  const [local, setLocal] = useState<string[] | null>(null);
  useEffect(() => {
    listQKeys()
      .then((ks) => setLocal([...new Set(ks.filter((k) => k.chainId === LIVE_NETWORK?.chain.id).flatMap((k) => k.vaults))]))
      .catch(() => setLocal([]));
  }, [vault]);
  const base = vault ? `/app/v/${LIVE_NETWORK?.chain.id}/${vault.toLowerCase()}` : '';
  const vaultItems: Item[] = vault
    ? [
        { id: 'overview', href: `${base}/overview`, label: 'Overview', icon: 'i-vault' },
        { id: 'deposit', href: `${base}/deposit`, label: 'Deposit', icon: 'i-in' },
        { id: 'withdrawals', href: `${base}/withdrawals`, label: 'Withdrawals', icon: 'i-out' },
        { id: 'security', href: `${base}/security`, label: 'Security', icon: 'i-shield' },
      ]
    : [];
  const appItems: Item[] = [
    { id: 'vaults', href: '/app', label: 'Vaults', icon: 'i-people' },
    { id: 'setup', href: '/app/setup', label: 'Create', icon: 'i-new' },
    { id: 'restore', href: '/app/restore', label: 'Restore', icon: 'i-key' },
  ];
  // Phones: the vault views plus "Vaults" inside a vault; the app pages elsewhere.
  const tabs: Item[] = vault ? [...vaultItems, appItems[0]] : appItems;
  const current = (id: ShellView) => (id === view ? ('page' as const) : undefined);

  return (
    <>
      <Sprite />
      <div className="app live-app">
        <aside className="side" aria-label="App navigation">
          <Wordmark />
          <div className="vaultchip" data-live="1">
            <b>{vault ? name || 'Vault' : 'QEEP app'}</b>
            <span className={vault ? 'num' : undefined}>
              {vault ? short(vault) : local === null ? '…' : `${local.length} ${local.length === 1 ? 'vault' : 'vaults'} on this device`}
            </span>
          </div>
          <nav className="side__nav" aria-label="App">
            {(vault ? vaultItems : appItems).map((it) => (
              <Link key={it.id} className="navlink" href={it.href} aria-current={current(it.id)}>
                <Ic id={it.icon} />
                {it.id === 'setup' ? 'Create a vault' : it.id === 'restore' ? 'Restore Q-Key' : it.id === 'vaults' ? 'All vaults' : it.label}
              </Link>
            ))}
          </nav>
          {local && local.length > 0 && (
            <nav className="side__vaults" aria-label="Vaults on this device">
              <p className="side__k">On this device</p>
              {local.slice(0, 6).map((v) => (
                <Link key={v} className="sidelink" href={`/app/v/${LIVE_NETWORK?.chain.id}/${v.toLowerCase()}/overview`} aria-current={vault?.toLowerCase() === v.toLowerCase() ? 'page' : undefined}>
                  <span className="side__vdot" aria-hidden="true" />
                  <span>
                    <VaultName address={v} />
                  </span>
                </Link>
              ))}
            </nav>
          )}
          <div className="side__foot">
            {vault &&
              appItems.map((it) => (
                <Link key={it.id} className="sidelink" href={it.href}>
                  <Ic id={it.icon} />
                  {it.id === 'setup' ? 'Create a vault' : it.id === 'restore' ? 'Restore Q-Key' : 'All vaults'}
                </Link>
              ))}
            <NetworkStatus />
          </div>
        </aside>
        <div className="live-app__col">
          <header className="apptop live-top">
            <Wordmark />
            <div className="live-top__acts">
              <AlertsBell vault={vault} />
              <WalletButton />
            </div>
          </header>
          <main className="appmain" id="main" tabIndex={-1}>
            <div className="view">{children}</div>
            <p className="small muted live-app__foot">Built on Robinhood Chain. QEEP is not affiliated with Robinhood.</p>
          </main>
        </div>
        <nav className="tabbar" aria-label="App" style={{ gridTemplateColumns: `repeat(${tabs.length},1fr)` }}>
          {tabs.map((it) => (
            <Link key={it.id} className="tab" href={it.href} aria-current={current(it.id)}>
              <Ic id={it.icon} />
              {it.label}
            </Link>
          ))}
        </nav>
      </div>
    </>
  );
}

/** Sidebar footer: the target network and how fresh the indexed data is (XS-03, XS-06). Refreshes every 30 seconds. */
function NetworkStatus() {
  const online = useOnline();
  const [st, setSt] = useState<ApiStatus | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = () => fetchStatus().then((x) => live && setSt(x));
    void load();
    const t = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  const state = !online ? 'Offline' : st === undefined ? 'Checking…' : st === null ? 'Index unavailable' : st.freshness === 'fresh' ? 'Synced' : 'Syncing';
  const bad = !online || st === null;
  return (
    <div className="side__net" data-testid="side-network">
      <p className="side__netname">
        <i className={bad ? 'is-bad' : st?.freshness === 'fresh' ? 'is-ok' : ''} aria-hidden="true" />
        {LIVE_NETWORK?.name}
      </p>
      <p className="side__netstate">
        {state}
        {st?.indexedBlock ? (
          <>
            {' · block '}
            <span className="num">{st.indexedBlock.toLocaleString('en-US')}</span>
          </>
        ) : null}
      </p>
      <p className="side__legal">Built on Robinhood Chain. QEEP is not affiliated with Robinhood.</p>
    </div>
  );
}
