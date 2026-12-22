/*
 * In-app alerts: turns indexed vault events into short notices for the bell panel and the toasts.
 * Pure functions; polling and storage live in components/live/Alerts.tsx.
 *
 * The indexer records ERC-20 transfers from every token contract, and anyone can send a worthless or look-alike
 * token to a vault. Only ETH and tokens in the vault's own asset list are shown with an amount and symbol and may
 * raise a toast. Other tokens are listed as unlisted, by address. Zero-value transfers are dropped (address poisoning).
 */
import { formatUnits, zeroAddress } from 'viem';
import type { ApiActivity } from './reads';

export interface Pos {
  block: number;
  logIndex: number;
}

export type NoticeKind = 'deposit' | 'request' | 'flag' | 'cancel' | 'execute' | 'spill' | 'change';

/** Icon color: yellow while something waits, green when it went through, red when it was cancelled or failed. */
export type Tone = 'wait' | 'ok' | 'bad';

export interface Notice extends Pos {
  id: string;
  vault: string;
  kind: NoticeKind;
  tone: Tone;
  title: string;
  detail: string;
  /** The amount as written in `detail`, so it can be hidden. */
  amount?: string;
  /** ISO block time. */
  time: string;
  txHash: string;
  toast: boolean;
  /** Path inside the vault, for example `withdrawals/3`. */
  view: string;
}

export interface TokenInfo {
  symbol: string;
  decimals: number;
}

/** Tokens in the vault's asset list, keyed by lowercase address. */
export type Listed = Record<string, TokenInfo>;

const ETH: TokenInfo = { symbol: 'ETH', decimals: 18 };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const isNewer = (a: Pos, b: Pos) => a.block > b.block || (a.block === b.block && a.logIndex > b.logIndex);

export function amountText(value: bigint, t: TokenInfo): string {
  const [i, f = ''] = formatUnits(value, t.decimals).split('.');
  const frac = f.slice(0, 6).replace(/0+$/, '');
  if (i === '0' && !frac && value > 0n) return `<0.000001 ${t.symbol}`;
  return `${BigInt(i).toLocaleString('en-US')}${frac ? '.' + frac : ''} ${t.symbol}`;
}

/** What a request moves, by request id: executed and cancelled events carry only the id. */
export type Requests = Record<string, { asset: string; to: string; amount: string }>;

export function requestsIn(events: readonly ApiActivity[]): Requests {
  const out: Requests = {};
  for (const e of events) {
    const a = e.args as Record<string, string>;
    if (a.requestId !== undefined && a.asset && a.to && a.amount !== undefined) out[a.requestId] = { asset: a.asset, to: a.to, amount: a.amount };
  }
  return out;
}

export function toNotice(vault: string, a: ApiActivity, listed: Listed, requests: Requests = {}): Notice | null {
  const args = a.args as Record<string, string>;
  const base = { id: `${a.txHash}:${a.logIndex}`, vault: vault.toLowerCase(), block: a.blockNumber, logIndex: a.logIndex, time: a.blockTime, txHash: a.txHash, toast: false };
  const token = (asset: string): TokenInfo | undefined => (asset.toLowerCase() === zeroAddress ? ETH : listed[asset.toLowerCase()]);
  const req = { view: `withdrawals/${args.requestId}`, toast: true };
  const r = requests[args.requestId];
  const amount = (asset: string, v: string) => {
    const t = token(asset);
    return t ? amountText(BigInt(v), t) : `Token ${short(asset)}`;
  };
  switch (a.event) {
    case 'EthReceived': {
      const v = BigInt(args.amount);
      if (v === 0n) return null;
      return { ...base, kind: 'deposit', tone: 'ok', title: 'Deposit received', amount: amountText(v, ETH), detail: `${amountText(v, ETH)} from ${short(args.from)}`, toast: true, view: 'overview' };
    }
    case 'Transfer': {
      const v = BigInt(args.value);
      if (v === 0n) return null;
      const t = listed[a.contract.toLowerCase()];
      if (!t) return { ...base, kind: 'deposit', tone: 'wait', title: 'Unlisted token received', detail: `Token ${short(a.contract)} is not in this vault's asset list.`, view: 'overview' };
      return { ...base, kind: 'deposit', tone: 'ok', title: 'Deposit received', amount: amountText(v, t), detail: `${amountText(v, t)} from ${short(args.from)}`, toast: true, view: 'overview' };
    }
    case 'WithdrawRequested': {
      return { ...base, ...req, kind: 'request', tone: 'wait', title: `Withdrawal requested #${args.requestId}`, amount: amount(args.asset, args.amount), detail: `${amount(args.asset, args.amount)} to ${short(args.to)}` };
    }
    case 'WithdrawFlagged':
      return { ...base, ...req, kind: 'flag', tone: 'wait', title: `Withdrawal extended #${args.requestId}`, detail: 'A Timekeeper extended the Drip.' };
    case 'WithdrawCancelled':
      return { ...base, ...req, kind: 'cancel', tone: 'bad', title: `Withdrawal cancelled #${args.requestId}`, amount: r && amount(r.asset, r.amount), detail: r ? `${amount(r.asset, r.amount)} stays in the vault.` : 'The funds stay in the vault.' };
    case 'WithdrawExecuted':
      return { ...base, ...req, kind: 'execute', tone: 'ok', title: `Withdrawal executed #${args.requestId}`, amount: r && amount(r.asset, args.amountSent ?? r.amount), detail: r ? `${amount(r.asset, args.amountSent ?? r.amount)} sent to ${short(r.to)}` : 'The withdrawal left the vault.' };
    case 'Spilled':
      return { ...base, kind: 'spill', tone: 'ok', title: 'Emergency Spill', detail: `Assets were sent to the backup address ${short(args.backup)}.`, toast: true, view: 'overview' };
    case 'ChangeQueued':
      return { ...base, kind: 'change', tone: 'wait', title: 'Security change queued', detail: 'Review it in Security before it takes effect.', toast: true, view: 'security' };
    case 'ChangeCancelled':
      return { ...base, kind: 'change', tone: 'bad', title: 'Security change cancelled', detail: 'The current setting stays.', toast: true, view: 'security' };
    default:
      return null;
  }
}

/** `detail` with its amount replaced by `mask`. */
export const maskDetail = (n: { detail: string; amount?: string }, mask: string) => (n.amount ? n.detail.replace(n.amount, () => mask) : n.detail);

/** Newest position among events that happened before `since` (ms); events after it count as new. */
export function baseline(events: readonly ApiActivity[], since: number): Pos {
  let p: Pos = { block: -1, logIndex: -1 };
  for (const e of events) {
    const q = { block: e.blockNumber, logIndex: e.logIndex };
    if (new Date(e.blockTime).getTime() < since && isNewer(q, p)) p = q;
  }
  return p;
}
