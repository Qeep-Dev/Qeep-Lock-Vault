'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BaseError, UserRejectedRequestError } from 'viem';
import { useAccount, useConnect, useConnectors, useDisconnect, type Connector } from 'wagmi';
import { LIVE_NETWORK } from '@/vault/chain';
import { short } from './kit';
import { CopyAddress, MenuVaultTotal } from './Money';

/*
 * Wallet connection (DR-68, XS-01), shown at the top right of the live app shell. Disconnected: one "Connect wallet"
 * button that opens a picker (a centered dialog on desktop, a bottom sheet on small screens). Connected: an address
 * chip whose menu shows the network, the address (click to copy), the vault's total in USD, "Switch to …" when
 * the wallet is on another chain, and Disconnect. The wallet pays gas and sends transactions; the Q-Key never reaches it.
 *
 * Which wallets appear: every EIP-6963 wallet that announced itself in this browser, with its own name and icon,
 * plus WalletConnect when a project ID is configured. The generic `injected` connector points at whichever wallet
 * owns window.ethereum, so it is listed only when no wallet announced itself. Support for the target chain is
 * checked at connect time: a wallet that cannot switch to it (for example one with a fixed chain list) is
 * disconnected again with an explanation, instead of being hidden by a hard-coded list that would go stale.
 */

/** EIP-6963 wallets first; the generic injected entry only when nothing announced itself. Exported for tests. */
export function visibleConnectors<T extends { id: string; type: string }>(all: readonly T[]): T[] {
  const announced = all.filter((c) => c.type === 'injected' && c.id !== 'injected');
  const generic = all.filter((c) => c.id === 'injected');
  const others = all.filter((c) => c.type !== 'injected');
  const seen = new Set<string>();
  return [...(announced.length ? announced : generic), ...others].filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

const isRejection = (e: unknown) =>
  (e instanceof BaseError && !!e.walk((x) => x instanceof UserRejectedRequestError)) || (e as { code?: number })?.code === 4001 || /reject|denied|cancel/i.test(String((e as Error)?.message));

const label = (c: Connector) => (c.id === 'injected' ? 'Browser wallet' : c.name);

function WalletIcon({ c }: { c: Connector }) {
  if (c.icon)
    // Icons are data URIs announced by the wallet (EIP-6963); next/image cannot optimize them.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={c.icon} alt="" width={28} height={28} />;
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
      {c.type === 'walletConnect' ? (
        <path d="M6.5 9.5c3-3 8-3 11 0M8.8 12c1.8-1.7 4.6-1.7 6.4 0M4 7c4.4-4 11.6-4 16 0M12 15.5v.01" strokeLinecap="round" />
      ) : (
        <>
          <rect x="3" y="6" width="18" height="13" rx="3" />
          <path d="M16 12.5h2M3 9h15" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

const noStore = () => () => undefined;
/** False on the server and during hydration, true right after. */
const useMounted = () => useSyncExternalStore(noStore, () => true, () => false);

const OPEN_PICKER = 'qeep:open-wallet-picker';
/** Opens the wallet picker from a page's own "Connect wallet" button, which gets the focus back if the user closes it. */
export const openWalletPicker = (from: HTMLElement) => window.dispatchEvent(new CustomEvent(OPEN_PICKER, { detail: from }));

export function WalletButton() {
  const { address, isConnected, chainId, connector } = useAccount();
  const connectors = useConnectors();
  const mounted = useMounted();
  const { connectAsync } = useConnect();
  const { disconnectAsync, disconnect } = useDisconnect();
  const [switching, setSwitching] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [switchErr, setSwitchErr] = useState('');
  const refocus = useRef<'trigger' | 'connected' | 'disconnected' | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);

  // The account menu closes on Escape or a click outside; Escape returns focus to the chip.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenu(false);
      trigger.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [menu]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      opener.current = (e as CustomEvent<HTMLElement>).detail;
      setOpen(true);
    };
    window.addEventListener(OPEN_PICKER, onOpen);
    return () => window.removeEventListener(OPEN_PICKER, onOpen);
  }, []);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Focus returns to the bar after the picker closes. Declared after the dialog effect so it runs after
  // dialog.close(), which restores focus on its own. After a connection it waits until the bar shows Disconnect.
  useEffect(() => {
    if (open || !refocus.current) return;
    if (refocus.current === 'connected' && !isConnected) return;
    if (refocus.current === 'disconnected' && isConnected) return;
    if (refocus.current === 'trigger' && menu) return;
    // Closed without a connection: back to the page button that opened the picker, if there was one.
    const back = refocus.current === 'trigger' && opener.current?.isConnected ? opener.current : trigger.current;
    refocus.current = null;
    opener.current = null;
    back?.focus();
  });

  if (!LIVE_NETWORK) return null;
  const net = LIVE_NETWORK;
  const target = net.chain.id;
  const wrong = isConnected && chainId !== target;
  // WalletConnect and announced wallets exist in the browser only, so the server cannot render them.
  const list = mounted ? visibleConnectors(connectors) : [];

  function close() {
    if (busy) return;
    setOpen(false);
    setErr('');
    refocus.current = 'trigger';
  }

  /**
   * Switches the wallet to the target chain through its own provider, adding the chain when the wallet does not
   * know it. Returns 'ok', 'rejected' (the user declined), or 'unsupported' (the wallet cannot use this chain).
   * The raw EIP-1193 codes are read here because wagmi reports a failed add-chain as a user rejection.
   */
  async function ensureChain(c: Connector): Promise<'ok' | 'rejected' | 'unsupported'> {
    const provider = (await c.getProvider().catch(() => null)) as { request(a: { method: string; params?: unknown[] }): Promise<unknown> } | null;
    if (!provider) return 'unsupported';
    const hex = `0x${target.toString(16)}`;
    const code = (e: unknown) => (e as { code?: number })?.code;
    try {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
      return 'ok';
    } catch (e) {
      if (code(e) === 4001) return 'rejected';
    }
    try {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hex,
            chainName: net.chain.name,
            nativeCurrency: net.chain.nativeCurrency,
            rpcUrls: [net.rpcUrl],
            blockExplorerUrls: net.explorer ? [net.explorer] : undefined,
          },
        ],
      });
      const now = await provider.request({ method: 'eth_chainId' }).catch(() => null);
      return now === hex || Number(now) === target ? 'ok' : 'unsupported';
    } catch (e) {
      return code(e) === 4001 ? 'rejected' : 'unsupported';
    }
  }

  async function pick(c: Connector) {
    setBusy(c.uid);
    setErr('');
    // WalletConnect opens its own window with the QR code. The picker is a modal dialog in the browser's top layer, which
    // would cover that window and make it unusable, so it steps aside and comes back only when the connection fails.
    const wc = c.type === 'walletConnect';
    if (wc) setOpen(false);
    try {
      const res = await connectAsync({ connector: c });
      if (res.chainId !== target) {
        const r = await ensureChain(c);
        if (r === 'unsupported') {
          await disconnectAsync({ connector: c }).catch(() => undefined);
          setOpen(true);
          setErr(`${label(c)} cannot use ${net.name}. Choose another wallet.`);
          setBusy(null);
          return;
        }
        // 'rejected': connected but on another network; the bar shows "Switch network".
      }
      setBusy(null);
      refocus.current = 'connected';
      setOpen(false);
    } catch (e) {
      setBusy(null);
      setOpen(true);
      // Closing the QR window is a way back to the picker, not a refusal in the wallet.
      if (wc && isRejection(e)) return;
      setErr(isRejection(e) ? 'You rejected the connection in your wallet.' : `${label(c)} could not connect. Try again, or choose another wallet.`);
    }
  }

  async function doSwitch() {
    setSwitchErr('');
    if (!connector) return;
    setSwitching(true);
    const r = await ensureChain(connector).finally(() => setSwitching(false));
    if (r === 'rejected') setSwitchErr('You rejected the network switch in your wallet.');
    if (r === 'unsupported') setSwitchErr(`This wallet cannot use ${net.name}. Disconnect and choose another wallet.`);
  }

  return (
    <div className="wbtn" data-testid="wallet-bar" ref={wrap}>
      {!isConnected ? (
        <button ref={trigger} className="btn btn--navy btn--sm" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} data-testid="connect-wallet">
          Connect wallet
        </button>
      ) : (
        <>
          <button
            ref={trigger}
            className={'wbtn__chip' + (wrong ? ' is-wrong' : '')}
            type="button"
            aria-expanded={menu}
            aria-controls="walletMenu"
            onClick={() => setMenu((m) => !m)}
            data-testid="wallet-chip"
          >
            <i className="wbtn__dot" aria-hidden="true" />
            {connector && <WalletIcon c={connector} />}
            <span className="num">{address ? short(address) : ''}</span>
            {wrong && <span className="wbtn__warn">Wrong network</span>}
            <svg className="wbtn__caret" viewBox="0 0 12 12" aria-hidden="true">
              <path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          {menu && (
            <div className="wbtn__menu" id="walletMenu" role="group" aria-label="Wallet" data-testid="wallet-menu">
              <p className="wbtn__net">
                <span className={'netchip' + (wrong ? ' netchip--bad' : ' netchip--ok')} data-testid="network-chip">
                  <i aria-hidden="true" />
                  {wrong ? 'Wrong network' : net.name}
                </span>
              </p>
              <div className="wbtn__card">
                {address && (
                  <div className="wbtn__row">
                    <span>Wallet</span>
                    <CopyAddress address={address} compact />
                  </div>
                )}
                <MenuVaultTotal onNavigate={() => setMenu(false)} />
              </div>
              {wrong && (
                <button className="btn btn--amber btn--sm btn--block" type="button" disabled={switching} onClick={doSwitch} data-testid="switch-network">
                  {switching ? 'Switching…' : `Switch to ${net.name}`}
                </button>
              )}
              {switchErr && (
                <p className="field__error" role="alert">
                  {switchErr}
                </p>
              )}
              <button
                className="wbtn__item"
                type="button"
                onClick={() => {
                  setMenu(false);
                  refocus.current = 'disconnected';
                  disconnect();
                }}
              >
                Disconnect
              </button>
            </div>
          )}
        </>
      )}

      <dialog ref={dlg} className="dlg wpick" aria-labelledby="wpickTitle" onCancel={(e) => (busy ? e.preventDefault() : (e.preventDefault(), close()))} onClick={(e) => e.target === dlg.current && close()}>
        <div className="dlg__in">
          <div className="dlg__head">
            <h2 id="wpickTitle">Connect a wallet</h2>
            <button className="btn btn--quiet btn--sm" type="button" onClick={close} aria-label="Close" disabled={!!busy}>
              Close
            </button>
          </div>
          <p className="dlg__lede">Your wallet pays gas and sends transactions. Manage your Q-Key in QEEP.</p>
          {list.length === 0 ? (
            <p className="note" style={{ marginTop: 16 }}>
              No wallet was detected in this browser. Install a wallet extension that supports {net.name}, then reload this page.
            </p>
          ) : (
            <ul className="wpick__list">
              {list.map((c) => (
                <li key={c.uid}>
                  <button className="wpick__opt" type="button" onClick={() => pick(c)} disabled={!!busy} aria-busy={busy === c.uid || undefined}>
                    <span className="wpick__i">
                      <WalletIcon c={c} />
                    </span>
                    <span className="wpick__t">
                      <b>{label(c)}</b>
                      <small>{busy === c.uid ? 'Waiting for your wallet…' : c.type === 'walletConnect' ? 'Scan with a mobile wallet' : 'Detected in this browser'}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {err && (
            <p className="field__error" role="alert" style={{ marginTop: 12 }}>
              {err}
            </p>
          )}
        </div>
      </dialog>
    </div>
  );
}
