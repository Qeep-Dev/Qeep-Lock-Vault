'use client';

/*
 * Shared pieces of the live app: formatting, banners, transaction steps, and the vault data hook.
 * Markup reuses the approved prototype classes (DR-09). Live code never imports src/demo.
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import { formatUnits, getAddress, isAddress as viemIsAddress, parseUnits, type Address, type Hex } from 'viem';
import { useAccount } from 'wagmi';
import { LIVE_NETWORK, explorerTx } from '@/vault/chain';
import { fetchStatus, readVault, type ApiStatus, type VaultSnapshot } from '@/vault/reads';
import type { TxStageEvent } from '@/vault/actions';
import { explainRead, type ReadProblem } from '@/vault/errors';
import { ENV_COPY } from '@/config/envCopy';
import { APPROVED } from './copy';
import { useOnline } from './useOnline';

export const short = (a: string) => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

export function fmtAmount(v: bigint, decimals: number, max = 6): string {
  const s = formatUnits(v, decimals);
  const [i, f = ''] = s.split('.');
  const frac = f.slice(0, max).replace(/0+$/, '');
  return `${Number(i).toLocaleString('en-US')}${frac ? '.' + frac : ''}`;
}

export function parseAmount(s: string, decimals: number): bigint | null {
  const t = s.trim();
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const f = t.split('.')[1] ?? '';
  if (f.length > decimals) return null;
  try {
    return parseUnits(t, decimals);
  } catch {
    return null;
  }
}

export const checkAddress = (s: string): Address | null => {
  const t = s.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(t)) return null;
  // Mixed case must carry a valid EIP-55 checksum; all-lowercase or all-uppercase is accepted.
  if (t !== t.toLowerCase() && t.slice(2) !== t.slice(2).toUpperCase() && !viemIsAddress(t, { strict: true })) return null;
  return getAddress(t);
};

export const DRIPS: { seconds: bigint; label: string }[] = [
  { seconds: 3600n, label: '1 hour' },
  { seconds: 86400n, label: '24 hours' },
  { seconds: 3n * 86400n, label: '3 days' },
  { seconds: 7n * 86400n, label: '7 days' },
];

export function duration(sec: bigint | number): string {
  let s = Number(sec);
  if (s <= 0) return '0 minutes';
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.ceil(s / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d} ${d === 1 ? 'day' : 'days'}`);
  if (h) parts.push(`${h} ${h === 1 ? 'hour' : 'hours'}`);
  if (m && !d) parts.push(`${m} ${m === 1 ? 'minute' : 'minutes'}`);
  return parts.slice(0, 2).join(' ');
}

export const dripLabel = (sec: bigint) => DRIPS.find((d) => d.seconds === sec)?.label ?? duration(sec);

export function countdown(sec: bigint | number): string {
  const s = Math.max(0, Number(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = Math.floor(s % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`;
}

export const when = (unixSec: bigint | number) =>
  new Date(Number(unixSec) * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const day = (unixSec: bigint | number) => new Date(Number(unixSec) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Chain time that keeps ticking between reads: snapshot timestamp + elapsed device time. */
export function useChainNow(base: bigint | undefined): bigint {
  const [now, setNow] = useState<bigint>(base ?? 0n);
  useEffect(() => {
    if (base === undefined) return;
    const at = Date.now();
    const tick = () => setNow(base + BigInt(Math.floor((Date.now() - at) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [base]);
  return now;
}

/** Fired after every vault read, so deposit alerts appear together with the new balance (Alerts.tsx). */
export const VAULT_READ_EVENT = 'qeep:vault-read';
/** Sent by the alerts when a vault event is found that the displayed snapshot does not include yet. */
export const VAULT_CHANGED_EVENT = 'qeep:vault-changed';

/**
 * Keeps balances and alerts in step. The sender lets listeners add promises to `wait` and shows its own part only
 * when they settle, or after `ms`, so neither side can hold up the other for long.
 */
export interface VaultSync {
  vault: string;
  /** Block of the snapshot (read) or of the newest event (changed). */
  block: number;
  wait: Promise<unknown>[];
}
export async function syncVault(name: string, vault: string, block: number, ms: number): Promise<void> {
  const detail: VaultSync = { vault: vault.toLowerCase(), block, wait: [] };
  window.dispatchEvent(new CustomEvent(name, { detail }));
  if (!detail.wait.length) return;
  await Promise.race([Promise.allSettled(detail.wait), new Promise((r) => setTimeout(r, ms))]);
}

/** Everything an alert can be about: balances, request states, and pending changes. */
const fingerprint = (s: VaultSnapshot) =>
  JSON.stringify([s.balances.map((b) => [b.asset, b.amount.toString()]), s.requests.map((r) => [r.id.toString(), r.executeAfter.toString(), r.state === 'ready' ? 'pending' : r.state]), s.pending.map((p) => [p.kind, p.data])]);

export interface VaultData {
  snap: VaultSnapshot | null;
  status: ApiStatus | null;
  error: ReadProblem | null;
  loading: boolean;
  reload: () => Promise<void>;
}

export function useVault(address: Address | null, intervalMs = 12_000): VaultData {
  const [snap, setSnap] = useState<VaultSnapshot | null>(null);
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [error, setError] = useState<ReadProblem | null>(null);
  const [loading, setLoading] = useState(true);
  const online = useOnline();
  const shown = useRef<VaultSnapshot | null>(null);
  const reload = useCallback(async () => {
    if (!address) return;
    try {
      const [s, st] = await Promise.all([readVault(address), fetchStatus()]);
      // When something changed, wait briefly for its alert so the new balance and the toast appear together.
      const prev = shown.current;
      const changed = !!prev && prev.address === s.address && fingerprint(prev) !== fingerprint(s);
      const synced = syncVault(VAULT_READ_EVENT, s.address, Number(s.blockNumber), 2_000);
      if (changed) await synced;
      // A slower, older read must not replace a newer one.
      if (shown.current?.address === s.address && shown.current.blockNumber > s.blockNumber) return;
      shown.current = s;
      setSnap(s);
      setStatus(st);
      setError(null);
    } catch (e) {
      setError(explainRead(e));
    } finally {
      setLoading(false);
    }
  }, [address]);
  useEffect(() => {
    if (!online) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial and periodic chain reads
    void reload();
    const t = setInterval(() => void reload(), intervalMs);
    return () => clearInterval(t);
  }, [reload, intervalMs, online]);
  useEffect(() => {
    if (!address) return;
    const onChanged = (e: Event) => {
      const d = (e as CustomEvent<VaultSync>).detail;
      // Each reader decides for itself: another one on the page may already show this block.
      if (d.vault === address.toLowerCase() && !(shown.current && shown.current.blockNumber >= BigInt(d.block))) d.wait.push(reload());
    };
    window.addEventListener(VAULT_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(VAULT_CHANGED_EVENT, onChanged);
  }, [address, reload]);
  return { snap, status, error, loading, reload };
}

/** XS-01/XS-03/XS-06 banners shared by every live page. */
export function NetworkBanners({ status, snap }: { status?: ApiStatus | null; snap?: VaultSnapshot | null }) {
  const online = useOnline();
  const { isConnected, chainId } = useAccount();
  const wrong = isConnected && LIVE_NETWORK && chainId !== LIVE_NETWORK.chain.id;
  return (
    <>
      {ENV_COPY && (
        <div className="banner banner--info" role="note" data-testid="env-banner">
          <p>{ENV_COPY.appBanner}</p>
        </div>
      )}
      {!online && (
        <div className="banner banner--warn" role="status" data-testid="offline-banner">
          <p>Offline. The data below may be out of date, and every action stays disabled.</p>
        </div>
      )}
      {wrong && LIVE_NETWORK && (
        <div className="banner banner--warn" role="status" data-testid="wrong-network">
          <p>{APPROVED.wrongNetwork(LIVE_NETWORK.name)}</p>
        </div>
      )}
      {online && status && status.freshness !== 'fresh' && (
        <div className="banner banner--info" role="status" data-testid="sync-banner">
          <p>{APPROVED.syncing(String(status.indexedBlock ?? snap?.blockNumber ?? '…'))}</p>
        </div>
      )}
    </>
  );
}

export function useCanWrite(): { ok: boolean; reason: string | null } {
  const online = useOnline();
  const { isConnected, chainId } = useAccount();
  if (!online) return { ok: false, reason: 'Offline.' };
  if (!isConnected) return { ok: false, reason: 'Connect a wallet at the top right to send transactions.' };
  if (LIVE_NETWORK && chainId !== LIVE_NETWORK.chain.id) return { ok: false, reason: APPROVED.wrongNetwork(LIVE_NETWORK.name) };
  return { ok: true, reason: null };
}

const STAGES = [
  { stage: 'qkey-signing', label: 'Q-Key signing' },
  { stage: 'wallet', label: 'Waiting for the wallet' },
  { stage: 'submitted', label: 'Submitted' },
  { stage: 'confirmed', label: 'Confirmed' },
] as const;

/** Transaction status (AC-26, XS-04). `withQKey` hides the signing step for ECDSA-only actions. */
export function TxProgress({ ev, withQKey = true }: { ev: TxStageEvent | null; withQKey?: boolean }) {
  if (!ev) return null;
  const stages = withQKey ? STAGES : STAGES.slice(1);
  const failed = ev.stage === 'failed';
  const idx = failed ? -1 : stages.findIndex((s) => s.stage === (ev.stage === 'unconfirmed' ? 'submitted' : ev.stage));
  const hash = 'hash' in ev ? (ev.hash as Hex | undefined) : undefined;
  const link = hash ? explorerTx(hash) : null;
  return (
    <div style={{ marginTop: 14 }}>
      {!failed && (
        <ol className="txsteps" aria-label="Transaction status">
          {stages.map((s, i) => (
            <li key={s.stage} className={i < idx || ev.stage === 'confirmed' ? 'is-done' : i === idx ? 'is-now' : ''} aria-current={i === idx ? 'step' : undefined}>
              <i aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ol>
      )}
      {ev.stage === 'unconfirmed' && (
        <p className="note" role="alert" style={{ marginTop: 10 }}>
          <b>Sent, not confirmed yet.</b> The network has not reported the result. The transaction may still go through, so check it before you send another one.
        </p>
      )}
      {failed && (
        <p className="field__error" role="alert">
          That did not go through. {ev.message}
        </p>
      )}
      {hash && (
        <p className="small" style={{ marginTop: 8 }}>
          Transaction <span className="num">{short(hash)}</span>
          {link && (
            <>
              {' · '}
              <a href={link} target="_blank" rel="noreferrer">
                View on explorer
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** Per-card error state with "Try again" (XS-07). */
export function RpcError({ problem, onRetry }: { problem: ReadProblem; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  async function retry() {
    setBusy(true);
    await onRetry();
    setBusy(false);
  }
  return (
    <div className="card rpcerr" data-testid="rpc-error">
      <span className="rpcerr__i" aria-hidden="true">
        <svg className="ic" viewBox="0 0 24 24">
          <path d="M3 9.5a13 13 0 0 1 4-2.5M21 9.5A13 13 0 0 0 11 6M6.5 13.2a8 8 0 0 1 3.6-2M17.5 13.2a8 8 0 0 0-2.3-1.5M12 18.5v.1M4 3.5l16 17" />
        </svg>
      </span>
      <div>
        <div role="alert">
          <h2 className="card__title">{problem.title}</h2>
          <p className="card__sub">{problem.message}</p>
        </div>
        <div className="rpcerr__act">
          {problem.retry ? (
            <button className="btn btn--navy btn--sm" type="button" onClick={retry} disabled={busy}>
              {busy ? 'Trying…' : 'Try again'}
            </button>
          ) : (
            <a className="btn btn--navy btn--sm" href="/app">
              All vaults
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
