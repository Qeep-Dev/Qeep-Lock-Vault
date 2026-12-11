/*
 * Reference Timekeeper rules (ARCHITECTURE.md section 10, USER_FLOWS.md UF-19). Used for subscription
 * rules (which requests notify) and for the bot's flag rules (when to record a flag intent).
 * Amount thresholds are exact base-unit integers per asset; asset 0x000…000 is ETH.
 */
import { isAddress, lower } from './hex';

export interface Rules {
  /** Notify on every request. Not allowed in flag rules. */
  all?: boolean;
  /** The destination was never used by an earlier request of this vault. */
  newDestination?: boolean;
  /** Amount strictly above the threshold for that asset, in base units. */
  amountAbove?: Record<string, string>;
  /** Allowed hours in UTC, [start, end). A request created outside this window matches. */
  outsideHoursUtc?: { start: number; end: number };
}

export type RuleName = 'all' | 'new_destination' | 'amount_above' | 'outside_hours';

const KEYS = new Set(['all', 'newDestination', 'amountAbove', 'outsideHoursUtc']);
const hour = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 23;

export function parseRules(input: unknown, opts: { allowAll: boolean } = { allowAll: true }): { ok: true; rules: Rules } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'rules must be an object' };
  const o = input as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!KEYS.has(k)) return { ok: false, error: `unknown rule "${k}"` };
  const rules: Rules = {};
  if (o.all !== undefined) {
    if (typeof o.all !== 'boolean') return { ok: false, error: 'all must be a boolean' };
    if (o.all && !opts.allowAll) return { ok: false, error: 'all is not allowed here' };
    if (o.all) rules.all = true;
  }
  if (o.newDestination !== undefined) {
    if (typeof o.newDestination !== 'boolean') return { ok: false, error: 'newDestination must be a boolean' };
    if (o.newDestination) rules.newDestination = true;
  }
  if (o.amountAbove !== undefined) {
    const a = o.amountAbove;
    if (!a || typeof a !== 'object' || Array.isArray(a)) return { ok: false, error: 'amountAbove must be an object' };
    const entries = Object.entries(a as Record<string, unknown>);
    if (entries.length > 16) return { ok: false, error: 'amountAbove allows at most 16 assets' };
    rules.amountAbove = {};
    for (const [asset, v] of entries) {
      if (!isAddress(asset)) return { ok: false, error: 'amountAbove keys must be token addresses' };
      if (typeof v !== 'string' || !/^\d{1,78}$/.test(v)) return { ok: false, error: 'amountAbove values must be base-unit integer strings' };
      rules.amountAbove[lower(asset)] = BigInt(v).toString();
    }
    if (!entries.length) delete rules.amountAbove;
  }
  if (o.outsideHoursUtc !== undefined) {
    const h = o.outsideHoursUtc as Record<string, unknown> | null;
    if (!h || typeof h !== 'object' || !hour(h.start) || !hour(h.end) || h.start === h.end || Object.keys(h).length !== 2)
      return { ok: false, error: 'outsideHoursUtc must be { start, end } with distinct hours 0-23' };
    rules.outsideHoursUtc = { start: h.start as number, end: h.end as number };
  }
  if (!rules.all && !rules.newDestination && !rules.amountAbove && !rules.outsideHoursUtc) return { ok: false, error: 'at least one rule is required' };
  return { ok: true, rules };
}

export interface RequestFacts {
  asset: string;
  amount: bigint;
  /** True when no earlier request of the same vault used this destination. */
  newDestination: boolean;
  /** Block time of the request. */
  at: Date;
}

/** Names of the rules that match. Empty means no match. */
export function evaluateRules(rules: Rules, f: RequestFacts): RuleName[] {
  const out: RuleName[] = [];
  if (rules.all) out.push('all');
  if (rules.newDestination && f.newDestination) out.push('new_destination');
  const threshold = rules.amountAbove?.[lower(f.asset)];
  if (threshold !== undefined && f.amount > BigInt(threshold)) out.push('amount_above');
  if (rules.outsideHoursUtc) {
    const { start, end } = rules.outsideHoursUtc;
    const h = f.at.getUTCHours();
    const inside = start < end ? h >= start && h < end : h >= start || h < end;
    if (!inside) out.push('outside_hours');
  }
  return out;
}
