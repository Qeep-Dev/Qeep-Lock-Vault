/*
 * Demo vault engine: state and state transitions, ported 1:1 from qeep-v2x1.html.
 *
 * This is a simulation. Nothing here touches a network, a wallet, or real cryptography,
 * and none of it encodes final protocol behavior: Spill partial failure (DR-14), the timing
 * of configuration changes (DR-21), and cancel-only permissions (DR-22) are still open.
 * The live app (P3) gets its own adapter behind src/vault/types.ts and never imports this file.
 */
import { ADDR, ASSETS, DRIPS, MAX_DELAY, MAX_TK, SYMS, TK_EXT, PRESET, dripIdx, dripOf, hex, type DripId, type Sym, type View } from './fixtures';
import { amt, isAddr, pad, short } from './format';

export type ReqStatus = 'pending' | 'ready' | 'cancelled' | 'executed';
export type ClosedBy = 'qkey' | 'addr' | 'spill' | 'anyone' | null;

export interface DemoRequest {
  id: string; n: number; asset: Sym; amount: number; to: string; dripId: DripId;
  createdAt: number; deadline: number; total: number; status: ReqStatus; extended: boolean; extendedBy?: string;
  key: number; closedBy: ClosedBy; closedAt: number | null; seed?: boolean; source?: 'app' | 'landing';
}
export type ChangeType = 'tk-add' | 'tk-remove' | 'backup' | 'root';
export interface DemoChange { id: string; type: ChangeType; createdAt: number; effectiveAt: number; key: number; addr?: string; root?: string }
export interface Activity { id: number; at: number; text: string; sub: string }
export interface DemoVault {
  preloaded: boolean; address: string; root: string; keysTotal: number; keysUsed: number; nonce: number;
  drip: DripId; backup: string; cancelAddr: string | null; timekeepers: string[];
}
export interface DemoState {
  vault: DemoVault; balances: Record<Sym, number>; requests: DemoRequest[]; changes: DemoChange[]; activity: Activity[];
  reqSeq: number; chgSeq: number; actSeq: number; rootSeq: number; vaultSeq: number; landingDismissed: string | null;
}
export interface DemoUi {
  wform: { asset: Sym; destMode: 'dest1' | 'dest2' | 'custom'; custom: string; amount: string; dripId: DripId | null; err: Record<string, string> };
  dform: { asset: Sym; amount: string; err: string; done: string };
  sec: { tkInput: string; tkErr: string; backupOpen: boolean; backupInput: string; backupErr: string };
  setup: { step: number; gen: number; root: string | null; drip: DripId; backup: string; cancel: string; tks: string[]; tkInput: string; err: Record<string, string>; creating: boolean };
  busy: Record<string, string>; activityAll: boolean; notice: { view: View; text: string } | null; copied: boolean; pendingFocus?: string | null;
}
export interface DemoRoute { app: boolean; view: View; anchor: string }

export type Result<T extends object = object> = ({ ok: true; say: string } & T) | { ok: false; error: string };

export function seedState(): DemoState {
  const now = Date.now(), day = 864e5;
  const root = hex(31, 64, '9f3a', 'b71c');
  return {
    vault: { preloaded: true, address: ADDR.vault, root, keysTotal: 1024, keysUsed: 2, nonce: 2, drip: '24h', backup: ADDR.backup, cancelAddr: ADDR.cancel, timekeepers: [ADDR.tk[0]] },
    balances: { ETH: 240, EXM: 120000, ACME: 800 },
    requests: [{ id: 'W-01', n: 1, asset: 'ETH', amount: 30, to: ADDR.dest2, dripId: '24h', createdAt: now - day - 5400e3, deadline: now - 5400e3, total: 30000, status: 'cancelled', extended: false, key: 1, closedBy: 'qkey', closedAt: now - day, seed: true }],
    changes: [],
    activity: [
      { id: 6, at: now - day, text: 'W-01 cancelled with Q-Key', sub: '0.30 ETH stays in the vault. One-time key 2 used.' },
      { id: 5, at: now - day - 5400e3, text: 'W-01 requested: 0.30 ETH to ' + short(ADDR.dest2), sub: 'Authorized with Q-Key, one-time key 1. Drip 24 hours.' },
      { id: 4, at: now - 3 * day, text: 'Deposited 8.00 ACME', sub: 'Fictional Stock Token.' },
      { id: 3, at: now - 4 * day, text: 'Deposited 1,200.00 EXM', sub: 'Example ERC-20.' },
      { id: 2, at: now - 5 * day, text: 'Deposited 2.40 ETH', sub: '' },
      { id: 1, at: now - 5 * day - 600e3, text: 'Demo vault created', sub: 'Default Drip 24 hours. Backup ' + short(ADDR.backup) + '.' },
    ],
    reqSeq: 1, chgSeq: 0, actSeq: 6, rootSeq: 0, vaultSeq: 0, landingDismissed: null,
  };
}
export function freshUi(): DemoUi {
  return {
    wform: { asset: 'ETH', destMode: 'dest1', custom: '', amount: '', dripId: null, err: {} },
    dform: { asset: 'ETH', amount: '1.00', err: '', done: '' },
    sec: { tkInput: '', tkErr: '', backupOpen: false, backupInput: '', backupErr: '' },
    setup: { step: 0, gen: 0, root: null, drip: '24h', backup: '', cancel: '', tks: [], tkInput: '', err: {}, creating: false },
    busy: {}, activityAll: false, notice: null, copied: false,
  };
}

/** The single in-memory demo store. It lives for the page session: a reload brings the preloaded vault back (UF-01). */
export const E: { state: DemoState; ui: DemoUi; route: DemoRoute } = {
  state: seedState(),
  ui: freshUi(),
  route: { app: false, view: 'overview', anchor: '' },
};

/* ---------- derived values ---------- */
export const isActive = (r: DemoRequest): boolean => r.status === 'pending' || r.status === 'ready';
export const reqById = (id: string): DemoRequest | undefined => E.state.requests.find((r) => r.id === id);
export const pendingOf = (sym: Sym): number => E.state.requests.filter((r) => r.asset === sym && isActive(r)).reduce((s, r) => s + r.amount, 0);
export const available = (sym: Sym): number => E.state.balances[sym] - pendingOf(sym);
export const keysLeft = (): number => E.state.vault.keysTotal - E.state.vault.keysUsed;
export const nextKey = (): number => E.state.vault.keysUsed + 1;
export const canPreset = (): boolean => available(PRESET.asset) >= PRESET.amount;
export const tkSlots = (): number => E.state.vault.timekeepers.length + E.state.changes.filter((c) => c.type === 'tk-add').length;

function spendKey(): number { const v = E.state.vault; v.keysUsed += 1; v.nonce += 1; return v.keysUsed; }
function logAct(text: string, sub?: string): void { E.state.activity.unshift({ id: ++E.state.actSeq, at: Date.now(), text, sub: sub || '' }); }
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function progress(r: DemoRequest, now: number): number {
  const start = r.deadline - r.total;
  if (r.status === 'ready' || r.status === 'executed') return 1;
  const t = r.status === 'cancelled' ? (r.closedAt as number) : now;
  return Math.max(0, Math.min(1, (t - start) / r.total));
}
/** The request the landing hero card, Drip panel, and mascot follow. */
export function featured(): DemoRequest | null {
  const s = E.state, live = s.requests.filter(isActive);
  if (live.length) return live[live.length - 1];
  const last = s.requests[s.requests.length - 1];
  if (!last || last.seed || s.landingDismissed === last.id) return null;
  return last;
}

/* ---------- actions: every one validates before it mutates ---------- */
export function requestWithdrawal(o: { asset: Sym; amount: number; to: string; dripId: DripId; source?: 'app' | 'landing' }): Result<{ request: DemoRequest }> {
  const s = E.state, v = s.vault, d = dripOf(o.dripId);
  if (!ASSETS[o.asset]) return fail('Choose an asset.');
  if (!Number.isInteger(o.amount) || o.amount <= 0) return fail('Enter an amount greater than zero, with up to two decimals.');
  if (o.amount > available(o.asset)) return fail('Only ' + amt(Math.max(0, available(o.asset)), o.asset) + ' is available to request.');
  if (!isAddr(o.to)) return fail('Enter a destination address: 0x followed by 40 hex characters.');
  if (!d || dripIdx(d.id) < dripIdx(v.drip)) return fail('The delay cannot be shorter than this vault’s default Drip (' + dripOf(v.drip).label + ').');
  if (keysLeft() < 1) return fail('No one-time keys are left. Rotate the Q-Key root first.');
  const now = Date.now(), n = ++s.reqSeq, key = spendKey();
  const r: DemoRequest = { id: 'W-' + pad(n), n, asset: o.asset, amount: o.amount, to: String(o.to).trim(), dripId: d.id, createdAt: now, deadline: now + d.demo * 1000, total: d.demo * 1000, status: 'pending', extended: false, key, closedBy: null, closedAt: null, source: o.source || 'app' };
  s.requests.push(r);
  s.landingDismissed = null;
  logAct(r.id + ' requested: ' + amt(r.amount, r.asset) + ' to ' + short(r.to), 'Authorized with Q-Key, one-time key ' + key + '. Drip ' + d.label + '.');
  return { ok: true, request: r, say: 'Withdrawal requested: ' + amt(r.amount, r.asset) + ' to ' + short(r.to) + '. The Drip ends in ' + d.demo + ' seconds.' };
}
export function cancelRequest(id: string, via: 'qkey' | 'addr'): Result<{ request: DemoRequest }> {
  const r = reqById(id), v = E.state.vault;
  if (!r || r.status !== 'pending') return fail('This request can no longer be cancelled.');
  if (via === 'addr' && !v.cancelAddr) return fail('This vault has no cancel-only address.');
  if (via !== 'addr' && keysLeft() < 1) return fail('No one-time keys are left.');
  r.status = 'cancelled'; r.closedAt = Date.now(); r.closedBy = via === 'addr' ? 'addr' : 'qkey';
  const stays = amt(r.amount, r.asset) + ' stays in the vault.';
  if (via === 'addr') logAct(r.id + ' cancelled by cancel-only address ' + short(v.cancelAddr as string), stays);
  else { const key = spendKey(); logAct(r.id + ' cancelled with Q-Key', stays + ' One-time key ' + key + ' used.'); }
  return { ok: true, request: r, say: 'Withdrawal cancelled. Your ' + amt(r.amount, r.asset) + ' stays in the vault.' };
}
export function extendRequest(id: string): Result<{ request: DemoRequest }> {
  const r = reqById(id), tk = E.state.vault.timekeepers[0];
  if (!r || r.status !== 'pending') return fail('Only a pending request can be extended.');
  if (!tk) return fail('This vault has no Timekeeper.');
  if (r.extended) return fail('This request has already been extended once.');
  r.deadline += TK_EXT.demo * 1000; r.total += TK_EXT.demo * 1000; r.extended = true; r.extendedBy = tk;
  logAct('Timekeeper ' + short(tk) + ' extended ' + r.id + ' by ' + TK_EXT.label, TK_EXT.demo + ' demo seconds added. No further extension is allowed on this request.');
  return { ok: true, request: r, say: 'Timekeeper extended the delay by ' + TK_EXT.label + ', ' + TK_EXT.demo + ' demo seconds.' };
}
export function executeRequest(id: string): Result<{ request: DemoRequest }> {
  const s = E.state, r = reqById(id);
  if (!r || r.status !== 'ready') return fail('This request is not ready to execute.');
  if (s.balances[r.asset] < r.amount) return fail('The vault no longer holds enough ' + r.asset + '.');
  s.balances[r.asset] -= r.amount;
  r.status = 'executed'; r.closedAt = Date.now(); r.closedBy = 'anyone';
  logAct(r.id + ' executed: ' + amt(r.amount, r.asset) + ' sent to ' + short(r.to), 'Vault balance now ' + amt(s.balances[r.asset], r.asset) + '.');
  return { ok: true, request: r, say: 'Withdrawal executed. ' + amt(r.amount, r.asset) + ' sent. Vault balance ' + amt(s.balances[r.asset], r.asset) + '.' };
}
export function deposit(sym: Sym, amount: number): Result {
  const s = E.state;
  if (!ASSETS[sym]) return fail('Choose an asset.');
  if (!Number.isInteger(amount) || amount <= 0) return fail('Enter an amount greater than zero, with up to two decimals.');
  if (s.balances[sym] + amount > 99999999) return fail('That is more than this demo vault displays. Try a smaller amount.');
  s.balances[sym] += amount;
  logAct('Deposited ' + amt(amount, sym), 'Vault balance now ' + amt(s.balances[sym], sym) + '.');
  return { ok: true, say: 'Deposited ' + amt(amount, sym) + '. Vault balance ' + amt(s.balances[sym], sym) + '.' };
}
let spillLock = false;
/** Demo Spill: moves every demo asset and closes open requests. The live partial-failure behavior is open (DR-14). */
export function spill(): Result {
  const s = E.state;
  const total = SYMS.reduce((n, k) => n + s.balances[k], 0);
  if (spillLock || total <= 0) return fail('There is nothing left to spill.');
  if (keysLeft() < 1) return fail('No one-time keys are left.');
  spillLock = true;
  const key = spendKey(), moved = SYMS.map((k) => amt(s.balances[k], k)).join(', ');
  let closed = 0;
  s.requests.forEach((r) => { if (isActive(r)) { r.status = 'cancelled'; r.closedBy = 'spill'; r.closedAt = Date.now(); closed++; } });
  SYMS.forEach((k) => { s.balances[k] = 0; });
  logAct('Emergency Spill: all assets sent to backup ' + short(s.vault.backup), moved + '. ' + (closed ? closed + ' open withdrawal' + (closed > 1 ? 's' : '') + ' closed. ' : '') + 'One-time key ' + key + ' used.');
  spillLock = false;
  return { ok: true, say: 'Emergency Spill complete. All assets were sent to the backup address.' };
}

export const CHANGE_TEXT: Record<ChangeType, (c: DemoChange) => string> = {
  'tk-add': (c) => 'add Timekeeper ' + short(c.addr as string),
  'tk-remove': (c) => 'remove Timekeeper ' + short(c.addr as string),
  backup: (c) => 'backup address to ' + short(c.addr as string),
  root: (c) => 'Q-Key Merkle root to ' + short(c.root as string),
};
export function queueChange(type: ChangeType, payload: { addr?: string; root?: string }): Result<{ change: DemoChange }> {
  const s = E.state, v = s.vault;
  if (keysLeft() < 1) return fail('No one-time keys are left.');
  if (type === 'tk-add') {
    if (!isAddr(payload.addr)) return fail('Enter an address: 0x followed by 40 hex characters.');
    if (v.timekeepers.indexOf(payload.addr as string) >= 0) return fail('That address is already a Timekeeper.');
    if (s.changes.some((c) => c.type === 'tk-add' && c.addr === payload.addr)) return fail('That address is already waiting to be added.');
    if (tkSlots() >= MAX_TK) return fail('A vault can have up to ' + MAX_TK + ' Timekeepers.');
  } else if (type === 'tk-remove') {
    if (v.timekeepers.indexOf(payload.addr as string) < 0) return fail('That address is not a Timekeeper.');
    if (s.changes.some((c) => c.type === 'tk-remove' && c.addr === payload.addr)) return fail('That removal is already pending.');
  } else if (type === 'backup') {
    if (!isAddr(payload.addr)) return fail('Enter an address: 0x followed by 40 hex characters.');
    if (payload.addr === v.backup) return fail('That is already the backup address.');
    if (s.changes.some((c) => c.type === 'backup')) return fail('A backup address change is already pending.');
  } else if (type === 'root') {
    if (s.changes.some((c) => c.type === 'root')) return fail('A Q-Key root change is already pending.');
  } else return fail('Unknown change.');
  const now = Date.now(), key = spendKey();
  const c: DemoChange = Object.assign({ id: 'C-' + ++s.chgSeq, type, createdAt: now, effectiveAt: now + MAX_DELAY.demo * 1000, key }, payload);
  s.changes.push(c);
  logAct('Change queued: ' + CHANGE_TEXT[type](c), 'Takes effect after the maximum delay, ' + MAX_DELAY.label + ' (' + MAX_DELAY.demo + ' demo seconds). One-time key ' + key + ' used.');
  return { ok: true, change: c, say: 'Change queued. It takes effect in ' + MAX_DELAY.demo + ' demo seconds.' };
}
/** Demo-only application of a due change. The live mechanism (lazy vs explicit apply) is open (DR-21). */
export function applyChange(c: DemoChange): void {
  const v = E.state.vault;
  if (c.type === 'tk-add') { if (v.timekeepers.indexOf(c.addr as string) < 0 && v.timekeepers.length < MAX_TK) v.timekeepers.push(c.addr as string); }
  else if (c.type === 'tk-remove') v.timekeepers = v.timekeepers.filter((a) => a !== c.addr);
  else if (c.type === 'backup') v.backup = c.addr as string;
  else if (c.type === 'root') { v.root = c.root as string; v.keysUsed = 0; v.keysTotal = 1024; }
  logAct('Change applied: ' + CHANGE_TEXT[c.type](c), c.type === 'root' ? 'A fresh set of 1,024 one-time keys is active.' : 'The maximum delay has elapsed.');
}
export function createVault(cfg: { root: string; drip: DripId; backup: string; cancel: string; tks: string[] }): Result {
  const seq = E.state.vaultSeq + 1;
  E.state = {
    vault: { preloaded: false, address: hex(400 + seq, 40), root: cfg.root, keysTotal: 1024, keysUsed: 0, nonce: 0, drip: cfg.drip, backup: cfg.backup, cancelAddr: cfg.cancel || null, timekeepers: cfg.tks.slice(0, MAX_TK) },
    balances: { ETH: 0, EXM: 0, ACME: 0 }, requests: [], changes: [], activity: [],
    reqSeq: 0, chgSeq: 0, actSeq: 0, rootSeq: 0, vaultSeq: seq, landingDismissed: null,
  };
  logAct('Demo vault created', 'Default Drip ' + dripOf(cfg.drip).label + '. Backup ' + short(cfg.backup) + '. ' + cfg.tks.length + ' Timekeeper' + (cfg.tks.length === 1 ? '' : 's') + '.');
  return { ok: true, say: 'Demo vault created. It is empty until you simulate a deposit.' };
}
export function resetDemo(): void { E.state = seedState(); E.ui = freshUi(); }
export function resetUi(): void { E.ui = freshUi(); }
export { logAct };
export { DRIPS };
