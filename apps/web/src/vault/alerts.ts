/*
 * In-app alerts: turns indexed vault events into short notices for the bell panel and the deposit toast.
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

export interface Notice extends Pos {
  id: string;
  vault: string;
  kind: NoticeKind;
  title: string;
  detail: string;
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
const reqId = (v: unknown) => `W-${String(v).padStart(2, '0')}`;

export const isNewer = (a: Pos, b: Pos) => a.block > b.block || (a.block === b.block && a.logIndex > b.logIndex);

export function amountText(value: bigint, t: TokenInfo): string {
  const [i, f = ''] = formatUnits(value, t.decimals).split('.');
  const frac = f.slice(0, 6).replace(/0+$/, '');
  if (i === '0' && !frac && value > 0n) return `<0.000001 ${t.symbol}`;
  return `${BigInt(i).toLocaleString('en-US')}${frac ? '.' + frac : ''} ${t.symbol}`;
}

export function toNotice(vault: string, a: ApiActivity, listed: Listed): Notice | null {
  const args = a.args as Record<string, string>;
  const base = { id: `${a.txHash}:${a.logIndex}`, vault: vault.toLowerCase(), block: a.blockNumber, logIndex: a.logIndex, time: a.blockTime, txHash: a.txHash, toast: false };
  const token = (asset: string): TokenInfo | undefined => (asset.toLowerCase() === zeroAddress ? ETH : listed[asset.toLowerCase()]);
  const req = { view: `withdrawals/${args.requestId}` };
  switch (a.event) {
    case 'EthReceived': {
      const v = BigInt(args.amount);
      if (v === 0n) return null;
      return { ...base, kind: 'deposit', title: 'Deposit received', detail: `${amountText(v, ETH)} from ${short(args.from)}`, toast: true, view: 'overview' };
    }
    case 'Transfer': {
      const v = BigInt(args.value);
      if (v === 0n) return null;
      const t = listed[a.contract.toLowerCase()];
      if (!t) return { ...base, kind: 'deposit', title: 'Unlisted token received', detail: `Token ${short(a.contract)} is not in this vault's asset list.`, view: 'overview' };
      return { ...base, kind: 'deposit', title: 'Deposit received', detail: `${amountText(v, t)} from ${short(args.from)}`, toast: true, view: 'overview' };
    }
    case 'WithdrawRequested': {
      const t = token(args.asset);
      return { ...base, ...req, kind: 'request', title: `${reqId(args.requestId)} requested`, detail: `${t ? amountText(BigInt(args.amount), t) : `Token ${short(args.asset)}`} to ${short(args.to)}` };
    }
    case 'WithdrawFlagged':
      return { ...base, ...req, kind: 'flag', title: `${reqId(args.requestId)} extended`, detail: 'A Timekeeper extended the Drip.' };
    case 'WithdrawCancelled':
      return { ...base, ...req, kind: 'cancel', title: `${reqId(args.requestId)} cancelled`, detail: 'The funds stay in the vault.' };
    case 'WithdrawExecuted':
      return { ...base, ...req, kind: 'execute', title: `${reqId(args.requestId)} executed`, detail: 'The withdrawal left the vault.' };
    case 'Spilled':
      return { ...base, kind: 'spill', title: 'Emergency Spill', detail: `Assets were sent to the backup address ${short(args.backup)}.`, view: 'overview' };
    case 'ChangeQueued':
      return { ...base, kind: 'change', title: 'Security change queued', detail: 'Review it in Security before it takes effect.', view: 'security' };
    case 'ChangeCancelled':
      return { ...base, kind: 'change', title: 'Security change cancelled', detail: 'The current setting stays.', view: 'security' };
    default:
      return null;
  }
}

/** Newest position among events that happened before `since` (ms); events after it count as new. */
export function baseline(events: readonly ApiActivity[], since: number): Pos {
  let p: Pos = { block: -1, logIndex: -1 };
  for (const e of events) {
    const q = { block: e.blockNumber, logIndex: e.logIndex };
    if (new Date(e.blockTime).getTime() < since && isNewer(q, p)) p = q;
  }
  return p;
}
