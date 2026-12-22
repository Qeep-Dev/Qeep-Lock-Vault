'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Address } from 'viem';
import { baseline, isNewer, toNotice, type Listed, type Notice, type NoticeKind, type Pos } from '@/vault/alerts';
import { LIVE_NETWORK, explorerTx } from '@/vault/chain';
import { listQKeys } from '@/vault/qkey-store';
import { fetchActivity, fetchListedTokens, type ApiActivity } from '@/vault/reads';
import { short } from './kit';

/*
 * In-app alerts: a bell with recent vault events and a toast when a deposit arrives. The provider sits in the /app
 * layout, so polling and visible toasts survive navigation between pages. It watches the vaults on this device and
 * the vault being viewed, through the indexer API. "Read" positions stay in this browser's localStorage.
 */
const POLL_MS = 15_000;
const TOAST_MS = 8_000;
const MAX_VAULTS = 6;
const MAX_TOASTS = 3;

interface AlertsState {
  notices: Notice[];
  unread: number;
  /** undefined: loading, false: the index did not answer. */
  available: boolean | undefined;
  watching: number;
  isUnread: (n: Notice) => boolean;
  markRead: () => void;
}

const Ctx = createContext<AlertsState | null>(null);
const seenKey = (vault: string) => `qeep:seen:${LIVE_NETWORK?.chain.id}:${vault}`;

function loadSeen(vault: string): Pos | null {
  try {
    const p = JSON.parse(localStorage.getItem(seenKey(vault)) ?? 'null') as Pos | null;
    return p && Number.isInteger(p.block) && Number.isInteger(p.logIndex) ? p : null;
  } catch {
    return null;
  }
}
function saveSeen(vault: string, p: Pos) {
  try {
    localStorage.setItem(seenKey(vault), JSON.stringify(p));
  } catch {
    /* storage unavailable: read state lasts for this tab only */
  }
}

const vaultHref = (n: Notice) => `/app/v/${LIVE_NETWORK?.chain.id}/${n.vault}/${n.view}`;

export function AlertsProvider({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const viewed = /^\/app\/v\/\d+\/(0x[0-9a-fA-F]{40})/.exec(path)?.[1].toLowerCase() ?? null;
  const [byVault, setByVault] = useState<Record<string, Notice[]>>({});
  const [seen, setSeen] = useState<Record<string, Pos>>({});
  const [available, setAvailable] = useState<boolean | undefined>(undefined);
  const [watching, setWatching] = useState(0);
  const [toasts, setToasts] = useState<Notice[]>([]);
  const startedAt = useRef(0);
  const toasted = useRef(new Map<string, Pos>());

  useEffect(() => {
    if (!LIVE_NETWORK) return;
    if (!startedAt.current) startedAt.current = Date.now();
    const chainId = LIVE_NETWORK.chain.id;
    let live = true;
    let running = false;

    async function poll() {
      if (running || document.visibilityState === 'hidden' || !navigator.onLine) return;
      running = true;
      try {
        const local = (await listQKeys().catch(() => [])).filter((k) => k.chainId === chainId).flatMap((k) => k.vaults.map((v) => v.toLowerCase()));
        const vaults = [...new Set([...(viewed ? [viewed] : []), ...local])].slice(0, MAX_VAULTS);
        const results = await Promise.all(
          vaults.map(async (v) => {
            const events = await fetchActivity(v as Address, 30);
            if (!events) return null;
            const listed: Listed = events.some((e) => e.event === 'Transfer' || e.event === 'WithdrawRequested') ? await fetchListedTokens(v as Address).catch(() => ({})) : {};
            return { v, events, listed };
          }),
        );
        if (!live) return;
        setWatching(vaults.length);
        const ok = results.filter((r) => r !== null);
        setAvailable(vaults.length === 0 || ok.length > 0);
        for (const r of ok) ingest(r.v, r.events, r.listed);
      } finally {
        running = false;
      }
    }

    function ingest(v: string, events: ApiActivity[], listed: Listed) {
      const notices = events.map((e) => toNotice(v, e, listed)).filter((n) => n !== null);
      const start = baseline(events, startedAt.current);
      const from = toasted.current.get(v) ?? start;
      const fresh = notices.filter((n) => n.toast && isNewer(n, from));
      const newest = events.reduce<Pos>((p, e) => (isNewer({ block: e.blockNumber, logIndex: e.logIndex }, p) ? { block: e.blockNumber, logIndex: e.logIndex } : p), from);
      toasted.current.set(v, newest);
      setByVault((m) => ({ ...m, [v]: notices }));
      setSeen((m) => {
        if (m[v]) return m;
        const stored = loadSeen(v);
        // First visit from this browser: history counts as read.
        if (!stored) saveSeen(v, start);
        return { ...m, [v]: stored ?? start };
      });
      if (fresh.length) setToasts((t) => [...fresh.filter((n) => !t.some((x) => x.id === n.id)), ...t].slice(0, MAX_TOASTS));
    }

    void poll();
    const t = setInterval(() => void poll(), POLL_MS);
    const wake = () => void poll();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [viewed]);

  const notices = useMemo(() => Object.values(byVault).flat().sort((a, b) => (isNewer(a, b) ? -1 : 1)).slice(0, 30), [byVault]);
  const isUnread = useCallback((n: Notice) => !!seen[n.vault] && isNewer(n, seen[n.vault]), [seen]);
  const markRead = useCallback(() => {
    setSeen((m) => {
      const next = { ...m };
      for (const n of notices) if (!next[n.vault] || isNewer(n, next[n.vault])) next[n.vault] = { block: n.block, logIndex: n.logIndex };
      for (const [v, p] of Object.entries(next)) if (p !== m[v]) saveSeen(v, p);
      return next;
    });
  }, [notices]);
  const value = useMemo<AlertsState>(() => ({ notices, unread: notices.filter(isUnread).length, available, watching, isUnread, markRead }), [notices, isUnread, available, watching, markRead]);
  const drop = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="region" aria-label="Deposit alerts" aria-live="polite">
        {toasts.map((n) => (
          <DepositToast key={n.id} n={n} onClose={drop} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** Closes after 8 seconds; hovering or focusing it pauses the countdown. */
function DepositToast({ n, onClose }: { n: Notice; onClose: (id: string) => void }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(TOAST_MS);
  useEffect(() => {
    if (paused) return;
    const at = Date.now();
    const t = setTimeout(() => onClose(n.id), left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(1000, left.current - (Date.now() - at));
    };
  }, [paused, n.id, onClose]);
  return (
    <div className="toast" data-testid="deposit-toast" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <span className="toast__i" aria-hidden="true">
        <Glyph kind="deposit" />
      </span>
      <div className="toast__x">
        <b>{n.title}</b>
        <p>
          {n.detail}. Vault {short(n.vault)}.
        </p>
        <Link className="toast__act" href={vaultHref(n)} onClick={() => onClose(n.id)}>
          Open vault
        </Link>
      </div>
      <button className="toast__close" type="button" aria-label="Dismiss" onClick={() => onClose(n.id)}>
        <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
      <span className="toast__bar" aria-hidden="true">
        <i style={{ animationDuration: `${TOAST_MS}ms` }} />
      </span>
    </div>
  );
}

const PATHS: Record<NoticeKind, string> = {
  deposit: 'M12 3.5V15M7 10.5l5 5 5-5M5 20.5h14',
  request: 'M12 20.5V9M7 13.5l5-5 5 5M5 3.5h14',
  execute: 'm5 12.5 4.5 4.5L19 7.5',
  cancel: 'M6 6l12 12M18 6 6 18',
  flag: 'M12 7v5l3 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
  spill: 'M12 4 21 19.5H3L12 4ZM12 10v4.4M12 17.2v.1',
  change: 'M12 3 5 6v5.2c0 4.4 2.9 8.3 7 9.8 4.1-1.5 7-5.4 7-9.8V6l-7-3Z',
};
function Glyph({ kind }: { kind: NoticeKind }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[kind]} />
    </svg>
  );
}

const time = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function AlertsBell({ vault }: { vault?: string }) {
  const s = useContext(Ctx);
  const [open, setOpen] = useState(false);
  // Items that were unread when the panel opened keep their marker while it stays open.
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  if (!s) return null;
  function toggle() {
    if (!open && s) {
      setMarked(new Set(s.notices.filter(s.isUnread).map((n) => n.id)));
      s.markRead();
    }
    setOpen(!open);
  }

  return (
    <div className="bell" ref={wrap}>
      <button
        ref={trigger}
        className="bell__btn"
        type="button"
        aria-expanded={open}
        aria-controls="alertsPanel"
        aria-label={s.unread ? `Notifications, ${s.unread} unread` : 'Notifications'}
        onClick={toggle}
        data-testid="alerts-bell"
      >
        <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2ZM10 21h4" />
        </svg>
        {s.unread > 0 && (
          <span className="bell__n num" aria-hidden="true">
            {s.unread > 9 ? '9+' : s.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="bell__panel" id="alertsPanel" role="group" aria-label="Notifications" data-testid="alerts-panel">
          <p className="bell__title">Notifications</p>
          {s.notices.length === 0 ? (
            <p className="bell__empty">
              {s.available === undefined
                ? 'Loading…'
                : !s.available
                  ? 'Notifications are not available right now. The indexer may still be catching up.'
                  : s.watching === 0
                    ? 'Create or open a vault to see its deposits and withdrawals here.'
                    : 'Nothing yet. Deposits, withdrawals, and security changes appear here.'}
            </p>
          ) : (
            <ul className="bell__list">
              {s.notices.map((n) => {
                const tx = explorerTx(n.txHash as `0x${string}`);
                return (
                  <li key={`${n.vault}:${n.id}`} className={marked.has(n.id) ? 'is-new' : undefined}>
                    <span className={`bell__i bell__i--${n.kind}`} aria-hidden="true">
                      <Glyph kind={n.kind} />
                    </span>
                    <div className="bell__x">
                      <Link href={vaultHref(n)} onClick={() => setOpen(false)}>
                        {n.title}
                      </Link>
                      <p>{n.detail}</p>
                      <small>
                        {time(n.time)} · Vault <span className="num">{short(n.vault)}</span>
                        {tx && (
                          <>
                            {' · '}
                            <a href={tx} target="_blank" rel="noreferrer">
                              Transaction
                            </a>
                          </>
                        )}
                      </small>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {vault && (
            <Link className="bell__foot" href={`/app/v/${LIVE_NETWORK?.chain.id}/${vault.toLowerCase()}/security#notifications`} onClick={() => setOpen(false)}>
              Set up Telegram alerts
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
