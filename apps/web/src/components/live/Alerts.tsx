'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Address } from 'viem';
import { baseline, isNewer, maskDetail, requestsIn, toNotice, type Listed, type Notice, type NoticeKind, type Pos } from '@/vault/alerts';
import { LIVE_NETWORK, explorerTx } from '@/vault/chain';
import { listQKeys } from '@/vault/qkey-store';
import { fetchActivity, fetchChainEvents, fetchListedTokens, headBlock, type ApiActivity } from '@/vault/reads';
import { VAULT_CHANGED_EVENT, VAULT_READ_EVENT, syncVault, type VaultSync } from './kit';
import { Loader } from './Loader';
import { VaultName } from './VaultName';
import { STARS, useHidden } from './Money';

/*
 * In-app alerts: a bell with recent vault events and a toast for deposits, withdrawals (requested, extended,
 * cancelled, executed), Spill, and security changes. The provider sits in the /app layout, so polling and visible
 * toasts survive navigation between pages. It watches the vaults on this device and the vault being viewed. New events
 * are read straight from the chain, every 5 seconds and with each vault read. For the vault on screen, the toast, the
 * bell, and the balance update together (syncVault in kit.tsx). Older history and unlisted tokens come from the indexer
 * API. "Read" positions stay in this browser's localStorage.
 */
const CHAIN_POLL_MS = 5_000;
const INDEX_POLL_MS = 15_000;
const LISTED_TTL_MS = 60_000;
/** Blocks re-read on every chain poll, and the most read at once (about 6 minutes on 46630, 4 on 4663). */
const OVERLAP = 20n;
const MAX_RANGE = 2_000n;
const TOAST_MS = 8_000;
const MAX_VAULTS = 6;
const MAX_TOASTS = 3;

interface AlertsState {
  /** Events read from the chain in this session, newest first, by lowercase vault address. */
  chainEvents: Record<string, ApiActivity[]>;
  notices: Notice[];
  unread: number;
  /** undefined: loading, false: the index did not answer. */
  available: boolean | undefined;
  watching: number;
  isUnread: (n: Notice) => boolean;
  markRead: () => void;
}

const Ctx = createContext<AlertsState | null>(null);
const eventId = (e: ApiActivity) => `${e.txHash}:${e.logIndex}`;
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
  const [chainEvents, setChainEvents] = useState<Record<string, ApiActivity[]>>({});
  const [seen, setSeen] = useState<Record<string, Pos>>({});
  const [available, setAvailable] = useState<boolean | undefined>(undefined);
  const [watching, setWatching] = useState(0);
  const [toasts, setToasts] = useState<Notice[]>([]);
  const startedAt = useRef(0);
  // Per vault: where "new" starts, what already raised a toast, and the two event sources.
  const start = useRef(new Map<string, Pos>());
  const toasted = useRef(new Set<string>());
  const indexed = useRef(new Map<string, ApiActivity[]>());
  const onchain = useRef(new Map<string, ApiActivity[]>());
  const listedCache = useRef(new Map<string, { at: number; tokens: Listed }>());
  const chainFrom = useRef<bigint | null>(null);
  const chainNext = useRef<bigint | null>(null);
  /** Newest block the page has read per vault. */
  const readBlock = useRef(new Map<string, number>());

  useEffect(() => {
    if (!LIVE_NETWORK) return;
    if (!startedAt.current) startedAt.current = Date.now();
    const chainId = LIVE_NETWORK.chain.id;
    let live = true;
    const paused = () => document.visibilityState === 'hidden' || !navigator.onLine;

    async function watched() {
      const local = (await listQKeys().catch(() => [])).filter((k) => k.chainId === chainId).flatMap((k) => k.vaults.map((v) => v.toLowerCase()));
      return [...new Set([...(viewed ? [viewed] : []), ...local])].slice(0, MAX_VAULTS);
    }

    async function listedTokens(v: string): Promise<Listed> {
      const hit = listedCache.current.get(v);
      if (hit && Date.now() - hit.at < LISTED_TTL_MS) return hit.tokens;
      const tokens = await fetchListedTokens(v as Address).catch(() => hit?.tokens ?? {});
      listedCache.current.set(v, { at: Date.now(), tokens });
      return tokens;
    }

    /** Runs `fn` one at a time; a call during a run schedules exactly one more. */
    function single(fn: () => Promise<void>) {
      let running = false;
      let again = false;
      return async () => {
        if (running) {
          again = true;
          return;
        }
        running = true;
        try {
          do {
            again = false;
            if (live && !paused()) await fn();
          } while (again && live);
        } catch {
          /* RPC or API unavailable: the next tick retries */
        } finally {
          running = false;
        }
      };
    }

    // Full history (withdrawals, changes, unlisted tokens) from the indexer.
    const pollIndex = single(async () => {
      const vaults = await watched();
      const results = await Promise.all(vaults.map(async (v) => ({ v, events: await fetchActivity(v as Address, 30), listed: await listedTokens(v) })));
      if (!live) return;
      setWatching(vaults.length);
      setAvailable(vaults.length === 0 || results.some((r) => r.events));
      for (const r of results) {
        if (!r.events) continue;
        indexed.current.set(r.v, r.events);
        settle(r.v, baseline(r.events, startedAt.current));
        void publish(r.v, r.listed);
      }
    });

    // New events straight from the chain, so toasts do not wait for the indexer.
    const pollChain = single(async () => {
      let head = await headBlock();
      // A load-balanced RPC may answer from a node behind the one that served the last vault read.
      const want = BigInt((viewed && readBlock.current.get(viewed)) || 0);
      for (let i = 0; i < 3 && head < want; i++) {
        await new Promise((r) => setTimeout(r, 250));
        head = await headBlock();
      }
      if (chainFrom.current === null) {
        chainFrom.current = chainNext.current = head + 1n;
        return;
      }
      const vaults = await watched();
      const listed = new Map(await Promise.all(vaults.map(async (v) => [v, await listedTokens(v)] as const)));
      const tokens = [...new Set([...listed.values()].flatMap((l) => Object.keys(l)))] as Address[];
      // Re-read a few blocks: a load-balanced RPC may answer from a node that is slightly behind.
      let from = chainNext.current! - OVERLAP;
      if (from < chainFrom.current) from = chainFrom.current;
      if (head - from > MAX_RANGE) from = head - MAX_RANGE;
      const found = await fetchChainEvents(vaults as Address[], tokens, from, head);
      if (!live) return;
      if (head >= chainNext.current!) chainNext.current = head + 1n;
      const publishing: Promise<void>[] = [];
      for (const v of new Set(found.map((f) => f.vault))) {
        const have = onchain.current.get(v) ?? [];
        const add = found.filter((f) => f.vault === v && !have.some((e) => eventId(e) === eventId(f.event))).map((f) => f.event);
        if (!add.length) continue;
        onchain.current.set(v, [...add, ...have].slice(0, 30));
        if (!start.current.has(v) && !indexed.current.has(v)) settle(v, { block: Number(chainFrom.current) - 1, logIndex: Number.MAX_SAFE_INTEGER });
        publishing.push(publish(v, listed.get(v) ?? {}));
      }
      await Promise.all(publishing);
    });

    /** Fixes where "new" starts for a vault, once. Without a stored position, earlier history counts as read. */
    function settle(v: string, p: Pos) {
      if (start.current.has(v)) return;
      start.current.set(v, p);
      const stored = loadSeen(v);
      if (!stored) saveSeen(v, p);
      setSeen((m) => (m[v] ? m : { ...m, [v]: stored ?? p }));
    }

    async function publish(v: string, listed: Listed) {
      // The chain copy wins over the indexed one: it also names what an executed or cancelled request moves.
      const chain = onchain.current.get(v) ?? [];
      const ids = new Set(chain.map(eventId));
      const events = [...chain, ...(indexed.current.get(v) ?? []).filter((e) => !ids.has(eventId(e)))];
      const requests = requestsIn(events);
      const list = events.map((e) => toNotice(v, e, listed, requests)).filter((n) => n !== null);
      const from = start.current.get(v);
      const fresh = from ? list.filter((n) => n.toast && isNewer(n, from) && !toasted.current.has(n.id)) : [];
      fresh.forEach((n) => toasted.current.add(n.id));
      // If the page shows an older balance, let it read the vault again first, then show everything at once.
      const newest = Math.max(-1, ...fresh.map((n) => n.block));
      if (v === viewed && newest >= 0) await syncVault(VAULT_CHANGED_EVENT, v, newest, 3_000);
      setByVault((m) => ({ ...m, [v]: list }));
      if (chain.length) setChainEvents((m) => (m[v] === chain ? m : { ...m, [v]: chain }));
      if (fresh.length) setToasts((t) => [...fresh, ...t].slice(0, MAX_TOASTS));
    }

    const both = () => {
      void pollChain();
      void pollIndex();
    };
    both();
    const t1 = setInterval(() => void pollChain(), CHAIN_POLL_MS);
    const t2 = setInterval(() => void pollIndex(), INDEX_POLL_MS);
    const onRead = (e: Event) => {
      const d = (e as CustomEvent<VaultSync>).detail;
      readBlock.current.set(d.vault, Math.max(d.block, readBlock.current.get(d.vault) ?? 0));
      d.wait.push(pollChain());
    };
    window.addEventListener(VAULT_READ_EVENT, onRead);
    document.addEventListener('visibilitychange', both);
    window.addEventListener('online', both);
    return () => {
      live = false;
      clearInterval(t1);
      clearInterval(t2);
      window.removeEventListener(VAULT_READ_EVENT, onRead);
      document.removeEventListener('visibilitychange', both);
      window.removeEventListener('online', both);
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
  const value = useMemo<AlertsState>(() => ({ chainEvents, notices, unread: notices.filter(isUnread).length, available, watching, isUnread, markRead }), [chainEvents, notices, isUnread, available, watching, markRead]);
  const drop = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="region" aria-label="Vault alerts" aria-live="polite">
        {toasts.map((n) => (
          <EventToast key={n.id} n={n} onClose={drop} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** Closes after 8 seconds; hovering or focusing it pauses the countdown. */
function EventToast({ n, onClose }: { n: Notice; onClose: (id: string) => void }) {
  const hidden = useHidden();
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
    <div className="toast" data-testid="event-toast" data-kind={n.kind} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <span className={`toast__i tone--${n.tone}`} aria-hidden="true">
        <EventIcon kind={n.kind} />
      </span>
      <div className="toast__x">
        <b>{n.title}</b>
        <p>
          {(hidden ? maskDetail(n, STARS) : n.detail).replace(/\.$/, '')}. <VaultName address={n.vault} prefix />.
        </p>
        <Link className="toast__act" href={vaultHref(n)} onClick={() => onClose(n.id)}>
          {n.view.startsWith('withdrawals/') ? 'View withdrawal' : n.view === 'security' ? 'Open Security' : 'Open vault'}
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
const NONE: ApiActivity[] = [];
/** Chain events of a vault, shown together with its toast; the activity list adds the indexed history. */
export const useChainEvents = (vault: string): ApiActivity[] => useContext(Ctx)?.chainEvents[vault.toLowerCase()] ?? NONE;

export function EventIcon({ kind }: { kind: NoticeKind }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[kind]} />
    </svg>
  );
}

const time = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function AlertsBell({ vault }: { vault?: string }) {
  const s = useContext(Ctx);
  const hidden = useHidden();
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
          {s.notices.length === 0 && s.available === undefined ? (
            <Loader size="card" title="Loading notifications" />
          ) : s.notices.length === 0 ? (
            <p className="bell__empty">
              {!s.available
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
                    <span className={`bell__i tone--${n.tone}`} aria-hidden="true">
                      <EventIcon kind={n.kind} />
                    </span>
                    <div className="bell__x">
                      <Link href={vaultHref(n)} onClick={() => setOpen(false)}>
                        {n.title}
                      </Link>
                      <p>{hidden ? maskDetail(n, STARS) : n.detail}</p>
                      <small>
                        {time(n.time)} · <VaultName address={n.vault} prefix />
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
