'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { zeroAddress, type Address } from 'viem';
import { isNewer, maskDetail, requestsIn, toNotice, type Listed, type NoticeKind, type Tone } from '@/vault/alerts';
import { explorerTx } from '@/vault/chain';
import { fetchActivity, type ApiActivity, type LiveRequest, type VaultSnapshot } from '@/vault/reads';
import { EventIcon, useChainEvents } from './Alerts';
import { fmtAmount, short } from './kit';
import { Loader } from './Loader';
import { STARS, useHidden } from './Money';
import { TAG, assetOf } from './RequestCard';

const FIRST = 6;

interface Row {
  id: string;
  kind: NoticeKind;
  tone: Tone;
  title: string;
  detail: string;
  /** Signed amount for money that entered or left the vault. */
  amount: string | null;
  incoming: boolean;
  at: Date;
  block: number;
  txHash: `0x${string}`;
  view: string;
}

/** Events the notifications leave out but the vault's history shows. */
function extra(a: ApiActivity, snap: VaultSnapshot): (Pick<Row, 'kind' | 'tone' | 'title' | 'detail' | 'view'> & { amount?: string }) | null {
  const args = a.args as Record<string, unknown>;
  const name = (x: unknown) => snap.balances.find((b) => b.asset.toLowerCase() === String(x).toLowerCase());
  switch (a.event) {
    case 'SpillAsset': {
      const t = name(args.asset);
      const what = t ? `${fmtAmount(BigInt(String(args.amount)), t.decimals)} ${t.symbol}` : `Token ${short(String(args.asset))}`;
      const ok = String(args.ok) === 'true';
      return { kind: 'spill', tone: ok ? 'ok' : 'bad', amount: t && what, title: ok ? 'Spill sent an asset' : 'Spill could not send an asset', detail: ok ? `${what} to the backup address` : `${what} stays in the vault`, view: 'overview' };
    }
    case 'ChangeApplied':
      return { kind: 'change', tone: 'ok', title: 'Security change applied', detail: 'The new setting is active.', view: 'security' };
    case 'AssetAdded':
      return { kind: 'change', tone: 'ok', title: 'Asset added to Spill', detail: name(args.token)?.symbol ?? `Token ${short(String(args.token))}`, view: 'security' };
    case 'VaultCreated':
      return { kind: 'change', tone: 'ok', title: 'Vault created', detail: 'Ready for its first deposit.', view: 'overview' };
    default:
      return null;
  }
}

function toRows(events: ApiActivity[], snap: VaultSnapshot, hidden: boolean): Row[] {
  const listed: Listed = Object.fromEntries(snap.balances.filter((b) => b.asset !== zeroAddress).map((b) => [b.asset.toLowerCase(), b]));
  const info = (asset: string) => snap.balances.find((b) => b.asset.toLowerCase() === asset.toLowerCase());
  const requests = {
    ...requestsIn(events),
    ...Object.fromEntries(snap.requests.map((r) => [r.id.toString(), { asset: r.asset as string, to: r.to as string, amount: r.amount.toString() }])),
  };
  return events.flatMap((a) => {
    const args = a.args as Record<string, string>;
    const n = toNotice(snap.address, a, listed, requests) ?? extra(a, snap);
    if (!n) return [];
    // The amount column repeats what the detail says, so the detail keeps only the counterparty.
    let moved: { asset: string; value: string; incoming: boolean; who: string } | null = null;
    if (a.event === 'EthReceived') moved = { asset: zeroAddress, value: args.amount, incoming: true, who: `From ${short(args.from)}` };
    else if (a.event === 'Transfer' && info(a.contract)) moved = { asset: a.contract, value: args.value, incoming: true, who: `From ${short(args.from)}` };
    else if (a.event === 'WithdrawExecuted' && requests[args.requestId]) {
      const r = requests[args.requestId];
      moved = { asset: r.asset, value: args.amountSent ?? r.amount, incoming: false, who: `To ${short(r.to)}` };
    }
    const t = moved && info(moved.asset);
    return [
      {
        id: `${a.txHash}:${a.logIndex}`,
        kind: n.kind,
        tone: n.tone,
        title: n.title,
        detail: moved && t ? moved.who : (hidden ? maskDetail(n, STARS) : n.detail).replace(/\.$/, ''),
        amount: moved && t ? hidden ? STARS : `${moved.incoming ? '+' : '−'}${fmtAmount(BigInt(moved.value), t.decimals)} ${t.symbol}` : null,
        incoming: !!moved?.incoming,
        at: new Date(a.blockTime),
        block: a.blockNumber,
        txHash: a.txHash,
        view: n.view,
      },
    ];
  });
}

function dayLabel(d: Date): string {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(new Date()) - day(d)) / 86_400_000);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}

/** The vault's events, newest first. New ones come from the chain with the toast, older ones from the indexer. */
function useEvents(snap: VaultSnapshot): { events: ApiActivity[]; items: ApiActivity[] | null | undefined } {
  const [items, setItems] = useState<ApiActivity[] | null | undefined>(undefined);
  const chain = useChainEvents(snap.address);
  useEffect(() => {
    let live = true;
    fetchActivity(snap.address as Address, 50).then((x) => live && setItems((old) => x ?? old ?? null));
    return () => {
      live = false;
    };
  }, [snap.address, snap.blockNumber]);
  const ids = new Set(chain.map((e) => `${e.txHash}:${e.logIndex}`));
  const events = [...chain, ...(items ?? []).filter((e) => !ids.has(`${e.txHash}:${e.logIndex}`))];
  events.sort((a, b) => (isNewer({ block: a.blockNumber, logIndex: a.logIndex }, { block: b.blockNumber, logIndex: b.logIndex }) ? -1 : 1));
  return { events, items };
}

const clock = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function TxLink({ hash, label, block }: { hash?: `0x${string}`; label: string; block?: number }) {
  const tx = hash && explorerTx(hash);
  if (!tx) return <span />;
  return (
    <a className="feed__tx" href={tx} target="_blank" rel="noreferrer" aria-label={`Transaction of ${label}, opens the explorer`} title={block ? `Block ${block.toLocaleString('en-US')}` : undefined}>
      <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 16 17 7M9.5 7H17v7.5" />
      </svg>
    </a>
  );
}

/** The event that closed a request: executed, cancelled, or the first Spill after it was made. */
function closedBy(r: LiveRequest, events: ApiActivity[]): ApiActivity | undefined {
  const own = (name: string) => events.find((e) => e.event === name && String((e.args as Record<string, unknown>).requestId) === r.id.toString());
  if (r.state === 'executed') return own('WithdrawExecuted');
  if (r.state === 'cancelled') return own('WithdrawCancelled');
  const made = own('WithdrawRequested');
  return made && events.findLast((e) => e.event === 'Spilled' && isNewer({ block: e.blockNumber, logIndex: e.logIndex }, { block: made.blockNumber, logIndex: made.logIndex }));
}

/**
 * Closed withdrawals in the same list as "Recent activity". The requests and their states come from the chain; the
 * time and the transaction link come from the events, so without the indexer the list stays and only those are missing.
 */
export function WithdrawalHistory({ snap, requests, base }: { snap: VaultSnapshot; requests: LiveRequest[]; base: string }) {
  const [all, setAll] = useState(false);
  const hidden = useHidden();
  const { events } = useEvents(snap);
  const rows = requests.map((r) => ({ r, ev: closedBy(r, events) }));
  rows.sort((a, b) => (b.ev ? b.ev.blockNumber : -1) - (a.ev ? a.ev.blockNumber : -1) || Number(b.r.id - a.r.id));
  const anyTime = rows.some((x) => x.ev);
  const days: { label: string; rows: typeof rows }[] = [];
  for (const x of all ? rows : rows.slice(0, FIRST)) {
    const label = x.ev ? dayLabel(new Date(x.ev.blockTime)) : anyTime ? 'Earlier' : 'Closed';
    if (days.at(-1)?.label === label) days.at(-1)!.rows.push(x);
    else days.push({ label, rows: [x] });
  }
  return (
    <div className="card feed" data-testid="history">
      {days.map((d) => (
        <section key={d.label} aria-label={d.label}>
          <h3 className="feed__day">{d.label}</h3>
          <ul>
            {d.rows.map(({ r, ev }) => {
              const a = assetOf(snap, r.asset);
              const done = r.state === 'executed';
              const title = `Withdrawal #${r.id}`;
              const amount = hidden ? STARS : `${done ? '−' : ''}${fmtAmount(r.amount, a.decimals)} ${a.symbol}`;
              return (
                <li className="feed__row" key={String(r.id)} data-testid={`req-${r.id}`}>
                  <span className={`bell__i tone--${done ? 'ok' : 'bad'}`} aria-hidden="true">
                    <EventIcon kind={done ? 'execute' : r.state === 'spilled' ? 'spill' : 'cancel'} />
                  </span>
                  <div className="feed__x">
                    <div className="feed__t">
                      <Link href={`${base}/withdrawals/${r.id}`}>{title}</Link>
                      <span className={'tag ' + TAG[r.state].cls}>{TAG[r.state].label}</span>
                    </div>
                    <p>{done ? `To ${short(r.to)}` : r.state === 'spilled' ? 'Closed by Emergency Spill' : 'Nothing left the vault'}</p>
                  </div>
                  <div className="feed__end">
                    <b className={'num' + (done ? '' : ' is-off')}>{amount}</b>
                    {ev && (
                      <p className="num">
                        <time dateTime={ev.blockTime}>{clock(new Date(ev.blockTime))}</time>
                      </p>
                    )}
                  </div>
                  <TxLink hash={ev?.txHash} label={title} block={ev?.blockNumber} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {rows.length > FIRST && (
        <button className="feed__more" type="button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show ${rows.length - FIRST} more`}
        </button>
      )}
    </div>
  );
}

/** Vault history grouped by day. */
export function Activity({ snap, safeBlock, base }: { snap: VaultSnapshot; safeBlock: number | null; base: string }) {
  const [all, setAll] = useState(false);
  const hidden = useHidden();
  const { events, items } = useEvents(snap);

  if (items === undefined)
    return (
      <div className="card">
        <Loader size="card" title="Loading activity" />
      </div>
    );
  const rows = toRows(events, snap, hidden);
  if (!rows.length)
    return (
      <div className="empty">
        <h3>{items === null ? 'Activity is not available yet' : 'No activity yet'}</h3>
        <p>{items === null ? 'The indexer may still be catching up. Balances and requests above come from the chain.' : 'Deposits, withdrawals, and security changes appear here.'}</p>
      </div>
    );

  const days: { label: string; rows: Row[] }[] = [];
  for (const r of all ? rows : rows.slice(0, FIRST)) {
    const label = dayLabel(r.at);
    if (days.at(-1)?.label === label) days.at(-1)!.rows.push(r);
    else days.push({ label, rows: [r] });
  }
  return (
    <div className="card feed" data-testid="activity">
      {days.map((d) => (
        <section key={d.label} aria-label={d.label}>
          <h3 className="feed__day">{d.label}</h3>
          <ul>
            {d.rows.map((r) => {
              return (
                <li className="feed__row" key={r.id}>
                  <span className={`bell__i tone--${r.tone}`} aria-hidden="true">
                    <EventIcon kind={r.kind} />
                  </span>
                  <div className="feed__x">
                    {r.view === 'overview' ? <b>{r.title}</b> : <Link href={`${base}/${r.view}`}>{r.title}</Link>}
                    <p>{r.detail}</p>
                  </div>
                  <div className="feed__end">
                    {r.amount && <b className={'num' + (r.incoming ? ' is-in' : '')}>{r.amount}</b>}
                    <p className="num">
                      {/* DR-27: events above the safe block are included by the sequencer but not yet posted to L1. */}
                      {safeBlock !== null && r.block > safeBlock && (
                        <span className="feed__un" title="Included by the chain, not final yet">
                          Unconfirmed
                        </span>
                      )}
                      <time dateTime={r.at.toISOString()}>{clock(r.at)}</time>
                    </p>
                  </div>
                  <TxLink hash={r.txHash} label={r.title} block={r.block} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {rows.length > FIRST && (
        <button className="feed__more" type="button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show ${rows.length - FIRST} more`}
        </button>
      )}
    </div>
  );
}
