/*
 * Live vault reads. Vault state, requests, pending changes, balances, and the leaf bitmap come from the chain
 * through the app's RPC (DR-04, UF-18: "read directly from the chain"). The indexer API supplies only the
 * sync status (XS-03) and activity history.
 */
import { decodeAbiParameters, erc20Abi, getAbiItem, getAddress, zeroAddress, type Address, type Hex } from 'viem';
import { qVaultAbi, qVaultFactoryAbi, CHANGE_KIND_BY_ID } from '@qeep/abi';
import { ChangeKind, LEAVES, encodeChangeData } from '@qeep/sdk';
import { isNetworkError } from './errors';
import { LIVE_NETWORK, MAX_LOG_RANGE } from './chain';
import { readClient } from './wagmi';

export interface VaultConfig {
  root: Hex;
  pubSeed: Hex;
  keyEpoch: bigint;
  requestEpoch: bigint;
  nonce: bigint;
  defaultDrip: bigint;
  backup: Address;
  cancelAddr: Address | null;
  timekeepers: Address[];
  assets: Address[];
}

export interface AssetBalance {
  asset: Address;
  symbol: string;
  decimals: number;
  amount: bigint;
}

export type RequestState = 'pending' | 'ready' | 'cancelled' | 'executed' | 'spilled';

export interface LiveRequest {
  id: bigint;
  asset: Address;
  to: Address;
  amount: bigint;
  executeAfter: bigint;
  flagged: boolean;
  epoch: bigint;
  state: RequestState;
}

export interface PendingChangeView {
  kind: number;
  name: (typeof CHANGE_KIND_BY_ID)[number];
  effectiveAt: bigint;
  data: Hex;
  /** Address for address kinds, the new root for ROOT. */
  value: string;
  /** effectiveAt has passed: the chain already uses the new value (DR-21). */
  inEffect: boolean;
}

export interface VaultSnapshot {
  chainId: number;
  address: Address;
  blockNumber: bigint;
  /** Latest block timestamp in seconds; countdowns use it, not the device clock (AC-14). */
  timestamp: bigint;
  config: VaultConfig;
  keysUsed: number;
  keysLeft: number;
  balances: AssetBalance[];
  requests: LiveRequest[];
  pending: PendingChangeView[];
  ethCap: bigint;
  capUntil: bigint;
}

export class NotQeepVaultError extends Error {
  constructor() {
    super('This address is not a QEEP vault on this network.');
    this.name = 'NotQeepVaultError';
  }
}

const MAX_REQUESTS = 100n;

const popcount = (x: bigint): number => {
  let n = 0;
  for (; x; x &= x - 1n) n++;
  return n;
};

function net() {
  if (!LIVE_NETWORK) throw new Error('This build has no live network');
  return LIVE_NETWORK;
}

/** Checks that `address` is a clone created by this deployment's factory. */
export async function assertQeepVault(address: Address): Promise<void> {
  const c = readClient();
  const code = await c.getCode({ address });
  if (!code || code === '0x') throw new NotQeepVaultError();
  let factory: Address;
  try {
    factory = await c.readContract({ address, abi: qVaultAbi, functionName: 'factory' });
  } catch (e) {
    if (isNetworkError(e)) throw e;
    throw new NotQeepVaultError();
  }
  if (factory.toLowerCase() !== net().factory.toLowerCase()) throw new NotQeepVaultError();
}

async function assetMeta(asset: Address): Promise<{ symbol: string; decimals: number }> {
  if (asset === zeroAddress) return { symbol: 'ETH', decimals: 18 };
  const c = readClient();
  const [symbol, decimals] = await Promise.all([
    c.readContract({ address: asset, abi: erc20Abi, functionName: 'symbol' }).catch(() => 'TOKEN'),
    c.readContract({ address: asset, abi: erc20Abi, functionName: 'decimals' }).catch(() => 18),
  ]);
  return { symbol: String(symbol).slice(0, 12), decimals: Number(decimals) };
}

const metaCache = new Map<string, Promise<{ symbol: string; decimals: number }>>();
export function tokenMeta(asset: Address) {
  const k = asset.toLowerCase();
  if (!metaCache.has(k)) metaCache.set(k, assetMeta(asset));
  return metaCache.get(k)!;
}

export function decodeChangeValue(kind: number, data: Hex): string {
  if (!data || data === '0x') return '';
  if (CHANGE_KIND_BY_ID[kind] === 'ROOT') return decodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], data)[0];
  return getAddress(decodeAbiParameters([{ type: 'address' }], data)[0]);
}

/** Balances of the vault's asset list only, for totals outside the vault pages. */
export async function readBalances(address: Address): Promise<AssetBalance[]> {
  const c = readClient();
  const a = getAddress(address);
  const cfg = await c.readContract({ address: a, abi: qVaultAbi, functionName: 'currentConfig' });
  return Promise.all(
    cfg.assets.map(async (asset) => ({
      asset,
      ...(await tokenMeta(asset)),
      amount: asset === zeroAddress ? await c.getBalance({ address: a }) : await c.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [a] }).catch(() => 0n),
    })),
  );
}

export async function readVault(address: Address): Promise<VaultSnapshot> {
  const c = readClient();
  const a = getAddress(address);
  const [block, cfg, words, requestCount, ethCap, capUntil] = await Promise.all([
    c.getBlock(),
    c.readContract({ address: a, abi: qVaultAbi, functionName: 'currentConfig' }),
    Promise.all([0n, 1n, 2n, 3n].map((w) => c.readContract({ address: a, abi: qVaultAbi, functionName: 'leafBitmap', args: [w] }))),
    c.readContract({ address: a, abi: qVaultAbi, functionName: 'requestCount' }),
    c.readContract({ address: a, abi: qVaultAbi, functionName: 'ethCap' }),
    c.readContract({ address: a, abi: qVaultAbi, functionName: 'capUntil' }),
  ]);
  const config: VaultConfig = {
    root: cfg.root,
    pubSeed: cfg.pubSeed,
    keyEpoch: cfg.keyEpoch,
    requestEpoch: cfg.requestEpoch,
    nonce: cfg.nonce,
    defaultDrip: cfg.defaultDrip,
    backup: cfg.backup,
    cancelAddr: cfg.cancelAddr === zeroAddress ? null : cfg.cancelAddr,
    timekeepers: [...cfg.timekeepers],
    assets: [...cfg.assets],
  };
  const now = block.timestamp;

  const first = requestCount > MAX_REQUESTS ? requestCount - MAX_REQUESTS + 1n : 1n;
  const ids: bigint[] = [];
  for (let id = requestCount; id >= first && id > 0n; id--) ids.push(id);

  const [balances, rawRequests, rawPending] = await Promise.all([
    Promise.all(
      config.assets.map(async (asset) => {
        const meta = await tokenMeta(asset);
        const amount =
          asset === zeroAddress
            ? await c.getBalance({ address: a })
            : await c.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [a] }).catch(() => 0n);
        return { asset, ...meta, amount };
      }),
    ),
    Promise.all(ids.map((id) => c.readContract({ address: a, abi: qVaultAbi, functionName: 'request', args: [id] }))),
    Promise.all(CHANGE_KIND_BY_ID.map((_, k) => c.readContract({ address: a, abi: qVaultAbi, functionName: 'pendingChange', args: [k] }))),
  ]);

  const requests: LiveRequest[] = rawRequests.map((r, i) => {
    let state: RequestState;
    if (r.status === 3) state = 'executed';
    else if (r.status === 2) state = 'cancelled';
    else if (r.epoch !== config.requestEpoch) state = 'spilled';
    else state = now >= r.executeAfter ? 'ready' : 'pending';
    return { id: ids[i], asset: r.asset, to: r.to, amount: r.amount, executeAfter: r.executeAfter, flagged: r.flagged, epoch: r.epoch, state };
  });

  const pending: PendingChangeView[] = [];
  rawPending.forEach(([effectiveAt, data], kind) => {
    if (effectiveAt === 0n) return;
    pending.push({ kind, name: CHANGE_KIND_BY_ID[kind], effectiveAt, data, value: decodeChangeValue(kind, data), inEffect: effectiveAt <= now });
  });

  const keysUsed = words.reduce((n, w) => n + popcount(w), 0);
  return {
    chainId: net().chain.id,
    address: a,
    blockNumber: block.number,
    timestamp: now,
    config,
    keysUsed,
    keysLeft: LEAVES - keysUsed,
    balances,
    requests,
    pending,
    ethCap,
    capUntil,
  };
}

// ---------- Indexer API (sync status, activity) ----------

export interface ApiStatus {
  indexedBlock: number | null;
  headBlock: number | null;
  safeBlock: number | null;
  lagSeconds: number | null;
  freshness: 'fresh' | 'stale' | 'unknown' | string;
}

export interface ApiActivity {
  kind: string;
  event: string;
  /** Contract that emitted the event; the token for ERC-20 `Transfer`. */
  contract: string;
  blockNumber: number;
  blockTime: string;
  txHash: Hex;
  logIndex: number;
  args: Record<string, unknown>;
}

async function api<T>(path: string): Promise<{ data: T; meta?: Record<string, unknown> } | null> {
  try {
    const res = await fetch(`/api/v1${path}`, { headers: { accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) {
      // Drain the body so the connection is released (an unread error body keeps the request open).
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    return (await res.json()) as { data: T };
  } catch {
    return null;
  }
}

export const fetchStatus = async (): Promise<ApiStatus | null> => (await api<ApiStatus>(`/status?chainId=${net().chain.id}`))?.data ?? null;

export const fetchActivity = async (vault: Address, limit = 20): Promise<ApiActivity[] | null> =>
  (await api<ApiActivity[]>(`/vaults/${net().chain.id}/${vault.toLowerCase()}/activity?limit=${limit}`))?.data ?? null;

/** ERC-20 tokens in the vault's asset list with their symbol and decimals, keyed by lowercase address. */
export async function fetchListedTokens(vault: Address): Promise<Record<string, { symbol: string; decimals: number }>> {
  const cfg = await readClient().readContract({ address: getAddress(vault), abi: qVaultAbi, functionName: 'currentConfig' });
  const tokens = cfg.assets.filter((a) => a !== zeroAddress);
  return Object.fromEntries(await Promise.all(tokens.map(async (a) => [a.toLowerCase(), await tokenMeta(a)] as const)));
}

/** Tokens the vault received and still holds that are not in `listed` (UF-20). The index finds them; the chain confirms. */
export async function fetchUnlistedTokens(vault: Address, listed: string[]): Promise<AssetBalance[]> {
  const events = (await fetchActivity(vault, 100)) ?? [];
  const known = new Set(listed.map((a) => a.toLowerCase()));
  const tokens = [...new Set(events.filter((e) => e.event === 'Transfer').map((e) => e.contract.toLowerCase()))].filter((t) => !known.has(t)).slice(0, 10);
  const found = await Promise.all(
    tokens.map(async (t) => {
      const asset = getAddress(t);
      const amount = await readClient()
        .readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [vault] })
        .catch(() => 0n);
      return amount > 0n ? { asset, ...(await tokenMeta(asset)), amount } : null;
    }),
  );
  return found.filter((x) => x !== null);
}

/** Current head, bypassing viem's short block number cache. */
export const headBlock = () => readClient().getBlockNumber({ cacheTime: 0 });

const ALERT_EVENTS = [
  getAbiItem({ abi: qVaultAbi, name: 'EthReceived' }),
  getAbiItem({ abi: qVaultAbi, name: 'WithdrawRequested' }),
  getAbiItem({ abi: qVaultAbi, name: 'WithdrawFlagged' }),
  getAbiItem({ abi: qVaultAbi, name: 'WithdrawCancelled' }),
  getAbiItem({ abi: qVaultAbi, name: 'WithdrawExecuted' }),
  getAbiItem({ abi: qVaultAbi, name: 'Spilled' }),
  getAbiItem({ abi: qVaultAbi, name: 'ChangeQueued' }),
  getAbiItem({ abi: qVaultAbi, name: 'ChangeCancelled' }),
] as const;

/**
 * Vault events read straight from the chain, in the indexer's activity shape, so alerts do not wait for the index.
 * ERC-20 deposits cover the given tokens only; other tokens arrive through `fetchActivity`. Executed and cancelled
 * events also get the request's asset, destination, and amount, which the event itself does not carry.
 */
export async function fetchChainEvents(vaults: Address[], tokens: Address[], fromBlock: bigint, toBlock: bigint): Promise<{ vault: string; event: ApiActivity }[]> {
  if (!vaults.length || fromBlock > toBlock) return [];
  const c = readClient();
  const [own, erc20] = await Promise.all([
    c.getLogs({ address: vaults, events: ALERT_EVENTS, fromBlock, toBlock, strict: true }),
    tokens.length ? c.getLogs({ address: tokens, event: getAbiItem({ abi: erc20Abi, name: 'Transfer' }), args: { to: vaults }, fromBlock, toBlock, strict: true }) : [],
  ]);
  const text = (args: object) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v])) as Record<string, unknown>;
  const found = [
    ...(await Promise.all(
      own.map(async (l) => {
        const args = text(l.args);
        if (l.eventName === 'WithdrawExecuted' || l.eventName === 'WithdrawCancelled') {
          const r = await c.readContract({ address: l.address, abi: qVaultAbi, functionName: 'request', args: [l.args.requestId] });
          Object.assign(args, { asset: r.asset, to: r.to, amount: r.amount.toString() });
        }
        return { l, vault: l.address, event: l.eventName as string, args };
      }),
    )),
    ...erc20.map((l) => ({ l, vault: l.args.to, event: 'Transfer', args: text(l.args) })),
  ];
  const times = new Map(
    await Promise.all([...new Set(found.map((f) => f.l.blockNumber))].map(async (n) => [n, Number((await c.getBlock({ blockNumber: n })).timestamp) * 1000] as const)),
  );
  return found.map(({ l, vault, event, args }) => ({
    vault: vault.toLowerCase(),
    event: {
      kind: event,
      event,
      contract: l.address.toLowerCase(),
      blockNumber: Number(l.blockNumber),
      blockTime: new Date(times.get(l.blockNumber)!).toISOString(),
      txHash: l.transactionHash,
      logIndex: l.logIndex,
      args,
    },
  }));
}

/** A vault that names a Q-Key root, with what its owner needs to recognize it. */
export interface VaultMatch {
  vault: Address;
  creator: Address;
  /** Block time of the creation, in seconds. */
  createdAt: bigint;
  backup: Address;
  cancelAddr: Address | null;
  timekeepers: Address[];
  defaultDrip: bigint;
}

/** Block ranges of at most `size` blocks that cover from..to, both included. */
export function logRanges(from: bigint, to: bigint, size = MAX_LOG_RANGE): { fromBlock: bigint; toBlock: bigint }[] {
  const out: { fromBlock: bigint; toBlock: bigint }[] = [];
  for (let a = from; a <= to; a += size) out.push({ fromBlock: a, toBlock: a + size - 1n < to ? a + size - 1n : to });
  return out;
}

/**
 * Vaults whose root is this one (`active`), or will be after a queued root change (`queued`, UF-16), read from the
 * chain only. `createVault` accepts any root from anyone, so a match does not prove who made the vault: the caller
 * shows the settings and lets the user choose (UF-06).
 *
 * Reads every vault of the factory, because a root that came from a rotation appears in no VaultCreated event. The
 * cost grows with the number of vaults: one request per nine million blocks and one per 100 vaults.
 */
export async function findVaultsForRoot(root: Hex, pubSeed: Hex): Promise<{ active: VaultMatch[]; queued: { vault: Address; effectiveAt: bigint }[] }> {
  const c = readClient();
  const event = getAbiItem({ abi: qVaultFactoryAbi, name: 'VaultCreated' });
  const created = [];
  for (const range of logRanges(net().fromBlock, await headBlock())) created.push(...(await c.getLogs({ address: net().factory, event, ...range, strict: true })));

  const want = root.toLowerCase();
  const change = encodeChangeData(ChangeKind.ROOT, { root, pubSeed }).toLowerCase();
  const active: VaultMatch[] = [];
  const queued: { vault: Address; effectiveAt: bigint }[] = [];
  for (let i = 0; i < created.length; i += 100) {
    const group = created.slice(i, i + 100);
    const calls = group.flatMap((l) => [
      { address: l.args.vault, abi: qVaultAbi, functionName: 'currentConfig' } as const,
      { address: l.args.vault, abi: qVaultAbi, functionName: 'pendingChange', args: [ChangeKind.ROOT] } as const,
    ]);
    const res = (c.chain?.contracts?.multicall3 ? await c.multicall({ contracts: calls, allowFailure: false, batchSize: 0 }) : await Promise.all(calls.map((x) => c.readContract(x as never)))) as unknown[];
    for (const [j, l] of group.entries()) {
      const cfg = res[2 * j] as { root: Hex; backup: Address; cancelAddr: Address; timekeepers: readonly Address[]; defaultDrip: bigint };
      const [effectiveAt, data] = res[2 * j + 1] as readonly [bigint, Hex];
      if (cfg.root.toLowerCase() === want)
        active.push({
          vault: getAddress(l.args.vault),
          creator: getAddress(l.args.creator),
          createdAt: (await c.getBlock({ blockNumber: l.blockNumber })).timestamp,
          backup: cfg.backup,
          cancelAddr: cfg.cancelAddr === zeroAddress ? null : cfg.cancelAddr,
          timekeepers: [...cfg.timekeepers],
          defaultDrip: cfg.defaultDrip,
        });
      else if (effectiveAt > 0n && data.toLowerCase() === change) queued.push({ vault: getAddress(l.args.vault), effectiveAt });
    }
  }
  return { active, queued };
}

/** What the factory applies to new vaults: who may create one, and the ETH limit they get (DR-20). */
export interface CreationRules {
  gate: boolean;
  /** The given wallet may create a vault while the gate is on. */
  allowed: boolean;
  ethCap: bigint;
  capUntil: bigint;
}

export async function readCreationRules(account?: Address): Promise<CreationRules> {
  const c = readClient();
  const f = { address: net().factory, abi: qVaultFactoryAbi } as const;
  const [gate, allowed, ethCap, capUntil] = await Promise.all([
    c.readContract({ ...f, functionName: 'betaGate' }),
    account ? c.readContract({ ...f, functionName: 'allowed', args: [account] }) : false,
    c.readContract({ ...f, functionName: 'ethCap' }),
    c.readContract({ ...f, functionName: 'capUntil' }),
  ]);
  return { gate, allowed, ethCap, capUntil };
}

/** ETH the vault still accepts, or null without a limit. Same rule as `QVault.receive()`. */
export function ethRoom(balance: bigint, ethCap: bigint, capUntil: bigint, now: bigint): bigint | null {
  if (now >= capUntil) return null;
  return balance >= ethCap ? 0n : ethCap - balance;
}
