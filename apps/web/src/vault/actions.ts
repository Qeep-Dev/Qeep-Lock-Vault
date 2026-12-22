/*
 * Q-Key actions and wallet transactions for the live app.
 *
 * Q-Key flow (UF-08, DR-04, DR-05):
 *   1. `prepareQAction` reads nonce, epochs, root, and block time from the chain and builds the Action.
 *   2. `authorizeQAction` reserves a leaf in the journal (persisted first), signs, stores the contract call in
 *      the outbox, and only then asks the wallet to send it.
 *   3. A rejected or failed send keeps the signed payload; "Send again" resends the identical bytes. A payload that
 *      reached the chain (landed or reverted) is never re-signed with the same leaf.
 *
 * The wallet only pays gas. It never sees the seed.
 */
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Abi, type Address, type Hex, type TransactionReceipt } from 'viem';
import { getAccount, sendTransaction, switchChain, writeContract } from 'wagmi/actions';
import type { Config } from 'wagmi';
import { qVaultAbi, qVaultFactoryAbi } from '@qeep/abi';
import {
  FIRST_RESERVED_LEAF,
  LEAVES,
  LeafJournal,
  addAssetAction,
  allowedOnReservedLeaf,
  cancelAction,
  cancelChangeAction,
  queueChangeAction,
  requestAction,
  signAction,
  spillAction,
  viemVaultReader,
  webLock,
  type Action,
  type QSig,
} from '@qeep/sdk';
import { LIVE_NETWORK } from './chain';
import { deleteOutbox, encodeArgs, decodeArgs, idbJournalStore, putOutbox, type OutboxItem, type StoredQKey } from './qkey-store';
import { getUnlocked } from './session';
import { readClient } from './wagmi';

/** Signatures stay valid for one hour of chain time (DR-15 `validUntil`). */
export const VALID_FOR_SECONDS = 3600n;

export type QIntent =
  | { type: 'request'; asset: Address; to: Address; amount: bigint; delay: bigint }
  | { type: 'cancel'; requestId: bigint }
  | { type: 'spill' }
  | { type: 'queueChange'; kind: number; data: Hex }
  | { type: 'cancelChange'; kind: number }
  | { type: 'addAsset'; token: Address };

export interface PreparedQAction {
  intent: QIntent;
  action: Action;
  /** Leaf the journal will most likely reserve; shown as "One-time key N of 1,024". */
  nextLeaf: number | null;
}

export type TxStageEvent =
  | { stage: 'qkey-signing' }
  | { stage: 'wallet' }
  | { stage: 'submitted'; hash: Hex }
  | { stage: 'confirmed'; hash: Hex; receipt: TransactionReceipt }
  | { stage: 'failed'; message: string; hash?: Hex };

export class TxFailedError extends Error {
  constructor(
    message: string,
    readonly hash?: Hex,
    readonly rejected = false,
  ) {
    super(message);
    this.name = 'TxFailedError';
  }
}

function net() {
  if (!LIVE_NETWORK) throw new Error('This build has no live network');
  return LIVE_NETWORK;
}

export function journalFor(qk: StoredQKey): LeafJournal {
  return new LeafJournal(idbJournalStore(qk.id), webLock(`qeep-journal:${qk.id}`));
}

/** Creates the journal for a Q-Key on first use (or after restore with the backup's journal). */
export async function ensureJournal(qk: StoredQKey): Promise<LeafJournal> {
  const store = idbJournalStore(qk.id);
  if (!(await store.load())) await store.save(LeafJournal.initial(qk.root, BigInt(qk.keyEpoch)));
  return journalFor(qk);
}

function buildAction(intent: QIntent, ctx: Parameters<typeof spillAction>[0], validUntil: bigint): Action {
  switch (intent.type) {
    case 'request':
      return requestAction(ctx, intent, validUntil);
    case 'cancel':
      return cancelAction(ctx, intent.requestId, validUntil);
    case 'spill':
      return spillAction(ctx, validUntil);
    case 'queueChange':
      return queueChangeAction(ctx, intent.kind as never, intent.data, validUntil);
    case 'cancelChange':
      return cancelChangeAction(ctx, intent.kind as never, validUntil);
    case 'addAsset':
      return addAssetAction(ctx, intent.token, validUntil);
  }
}

/** Fresh chain read → Action (DR-04). Call it right before showing the authorization dialog. */
export async function prepareQAction(qk: StoredQKey, vault: Address, intent: QIntent): Promise<PreparedQAction> {
  const reader = viemVaultReader(readClient(), vault);
  const st = await reader.state();
  if (st.root.toLowerCase() !== qk.root.toLowerCase()) throw new Error('This Q-Key is not the active key of this vault. Restore the current Q-Key from its backup.');
  const action = buildAction(intent, st, st.timestamp + VALID_FOR_SECONDS);
  const journal = await ensureJournal(qk);
  const s = await journal.state();
  const taken = new Set(s.entries.map((e) => e.leafIndex));
  const words = await reader.bitmapWords!();
  const used = (i: number) => ((words[i >> 8] >> BigInt(i & 255)) & 1n) === 1n;
  const pick = (from: number, to: number) => {
    for (let i = Math.max(from, s.floor); i < to; i++) if (!taken.has(i) && !used(i)) return i;
    return null;
  };
  let nextLeaf = pick(0, FIRST_RESERVED_LEAF);
  if (nextLeaf === null && allowedOnReservedLeaf(action.actionType, action.ref)) nextLeaf = pick(FIRST_RESERVED_LEAF, LEAVES);
  return { intent, action, nextLeaf };
}

const qsigArg = (q: QSig) => ({ leafIndex: q.leafIndex, sig: q.sig, proof: q.proof, validUntil: q.validUntil });

function callFor(intent: QIntent, q: QSig): { functionName: string; args: unknown[] } {
  const s = qsigArg(q);
  switch (intent.type) {
    case 'request':
      return { functionName: 'requestWithdraw', args: [intent.asset, intent.to, intent.amount, intent.delay, s] };
    case 'cancel':
      return { functionName: 'cancel', args: [intent.requestId, s] };
    case 'spill':
      return { functionName: 'spill', args: [s] };
    case 'queueChange':
      return { functionName: 'queueChange', args: [intent.kind, intent.data, s] };
    case 'cancelChange':
      return { functionName: 'cancelChange', args: [intent.kind, s] };
    case 'addAsset':
      return { functionName: 'addAsset', args: [intent.token, s] };
  }
}

/** Sign with the unlocked Q-Key, persist the payload, then send it through the wallet. */
export async function authorizeQAction(
  config: Config,
  qk: StoredQKey,
  vault: Address,
  prepared: PreparedQAction,
  label: string,
  onStage: (e: TxStageEvent) => void,
): Promise<{ receipt: TransactionReceipt; leafIndex: number }> {
  const u = getUnlocked(qk.id);
  if (!u) throw new Error('Unlock your Q-Key first.');
  onStage({ stage: 'qkey-signing' });
  const journal = await ensureJournal(qk);
  const reader = viemVaultReader(readClient(), vault);
  const signed = await signAction(u.seed, u.tree, journal, reader, prepared.action);
  const call = callFor(prepared.intent, signed.qsig);
  const item: OutboxItem = {
    digest: signed.digest,
    qkeyId: qk.id,
    vault,
    leafIndex: signed.qsig.leafIndex,
    functionName: call.functionName,
    args: encodeArgs(call.args),
    label,
    validUntil: prepared.action.validUntil.toString(),
    createdAt: new Date().toISOString(),
  };
  await putOutbox(item);
  const receipt = await sendOutbox(config, qk, item, onStage);
  return { receipt, leafIndex: signed.qsig.leafIndex };
}

/** Sends (or resends) a stored payload byte for byte. Used by "Send again" after a rejection or reload. */
export async function sendOutbox(config: Config, qk: StoredQKey, item: OutboxItem, onStage: (e: TxStageEvent) => void): Promise<TransactionReceipt> {
  const journal = journalFor(qk);
  const args = decodeArgs(item.args);
  const gas = item.functionName === 'spill' ? await spillGas(config, item.vault, args) : undefined;
  let receipt: TransactionReceipt;
  try {
    receipt = await sendContract(config, { address: item.vault, abi: qVaultAbi, functionName: item.functionName, args, gas }, onStage, async (hash) => {
      await putOutbox({ ...item, txHash: hash });
    });
  } catch (e) {
    if (e instanceof TxFailedError && e.hash) {
      // The payload is public now (in a reverted transaction). The leaf stays excluded forever (DR-05).
      await journal.markExpired(item.leafIndex);
      await deleteOutbox(item.digest);
    }
    throw e;
  }
  await journal.markConfirmed(item.leafIndex, receipt.transactionHash);
  await deleteOutbox(item.digest);
  return receipt;
}

/** Drops a stored payload whose signature expired before it was sent. Its leaf is never reused. */
export async function discardOutbox(qk: StoredQKey, item: OutboxItem): Promise<void> {
  await journalFor(qk).markExpired(item.leafIndex);
  await deleteOutbox(item.digest);
}

/**
 * Spill needs an explicit gas limit: the contract reverts with InsufficientGas() when a relayer starves the
 * per-asset transfers (DR-14), and wallet estimates plus a flat 30% were measured too tight on 46630.
 */
async function spillGas(config: Config, vault: Address, args: unknown[]): Promise<bigint> {
  const account = getAccount(config).address;
  const est = await readClient().estimateContractGas({ address: vault, abi: qVaultAbi, functionName: 'spill', args: args as never, account });
  return (est * 3n) / 2n;
}

async function ensureChain(config: Config): Promise<Address> {
  const acc = getAccount(config);
  if (!acc.address) throw new TxFailedError('Connect a wallet to send this transaction.');
  if (acc.chainId !== net().chain.id) {
    try {
      await switchChain(config, { chainId: net().chain.id });
    } catch {
      throw new TxFailedError(`Switch to ${net().name} to continue.`);
    }
  }
  return acc.address;
}

/** ECDSA transaction from the connected wallet (execute, flag, cancel-only, createVault, deposit). */
export async function sendContract(
  config: Config,
  req: { address: Address; abi: Abi; functionName: string; args: unknown[]; gas?: bigint; value?: bigint },
  onStage: (e: TxStageEvent) => void,
  onHash?: (hash: Hex) => Promise<void>,
): Promise<TransactionReceipt> {
  const account = await ensureChain(config);
  onStage({ stage: 'wallet' });
  let hash: Hex;
  try {
    // Simulate on the app's RPC first so a revert shows its reason before the wallet opens.
    await readClient().simulateContract({ ...req, account } as never);
    hash = await writeContract(config, { ...req, account, chainId: net().chain.id } as never);
  } catch (e) {
    const msg = explainError(e);
    onStage({ stage: 'failed', message: msg });
    throw new TxFailedError(msg, undefined, isRejection(e));
  }
  return waitFor(hash, onStage, onHash);
}

export async function sendEth(config: Config, to: Address, value: bigint, onStage: (e: TxStageEvent) => void): Promise<TransactionReceipt> {
  const account = await ensureChain(config);
  onStage({ stage: 'wallet' });
  let hash: Hex;
  try {
    hash = await sendTransaction(config, { account, to, value, chainId: net().chain.id });
  } catch (e) {
    const msg = explainError(e);
    onStage({ stage: 'failed', message: msg });
    throw new TxFailedError(msg, undefined, isRejection(e));
  }
  return waitFor(hash, onStage);
}

async function waitFor(hash: Hex, onStage: (e: TxStageEvent) => void, onHash?: (hash: Hex) => Promise<void>): Promise<TransactionReceipt> {
  await onHash?.(hash);
  onStage({ stage: 'submitted', hash });
  const receipt = await readClient().waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== 'success') {
    const msg = 'The transaction was included but reverted.';
    onStage({ stage: 'failed', message: msg, hash });
    throw new TxFailedError(msg, hash);
  }
  onStage({ stage: 'confirmed', hash, receipt });
  return receipt;
}

export const createVaultCall = (p: { root: Hex; pubSeed: Hex; backup: Address; cancelAddr: Address | null; defaultDrip: bigint; timekeepers: Address[] }) => ({
  address: net().factory,
  abi: qVaultFactoryAbi as Abi,
  functionName: 'createVault',
  args: [p.root, p.pubSeed, p.backup, p.cancelAddr ?? '0x0000000000000000000000000000000000000000', p.defaultDrip, p.timekeepers],
});

// ---------- Error copy ----------

const ERROR_COPY: Record<string, string> = {
  Expired: 'The Q-Key signature expired before it landed. Authorize again; a new one-time key will be used.',
  InvalidLeaf: 'The one-time key is not valid for this vault.',
  ReservedLeaf: 'Only Spill, cancel, and root rotation may use the last 8 keys. Rotate the Q-Key root first.',
  LeafAlreadyUsed: 'This one-time key was already used. Authorize again with a new key.',
  InvalidSignature: 'The Q-Key signature does not match this vault. The vault may use a different Q-Key.',
  NotPending: 'This request is no longer open.',
  StaleEpoch: 'This request was closed by an Emergency Spill.',
  DripEnded: 'This request can no longer be cancelled. The Drip has ended. Emergency Spill is still available.',
  DripNotEnded: 'This request is not ready to execute yet.',
  NotTimekeeper: 'The connected wallet is not a Timekeeper of this vault.',
  AlreadyFlagged: 'This request has already been extended once.',
  NotCancelAddress: 'The connected wallet is not the cancel-only address of this vault.',
  ChangeAlreadyPending: 'A change of this kind is already pending.',
  NoPendingChange: 'There is no pending change of this kind. It may have applied already.',
  InsufficientBalance: 'The vault no longer holds enough of this asset.',
  TransferFailed: 'The token refused the transfer. The request stays ready.',
  InsufficientGas: 'Not enough gas was sent for Emergency Spill. Try again.',
  EthCapExceeded: 'This deposit is above the beta cap.',
  NotAllowed: 'This wallet is not on the beta allowlist.',
  InvalidParams: 'The vault rejected these values.',
};

function isRejection(e: unknown): boolean {
  return e instanceof BaseError && !!e.walk((x) => x instanceof UserRejectedRequestError);
}

export function explainError(e: unknown): string {
  if (isRejection(e)) return 'You rejected the request in your wallet. Nothing was sent.';
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (rev instanceof ContractFunctionRevertedError) {
      const name = rev.data?.errorName;
      if (name && ERROR_COPY[name]) return ERROR_COPY[name];
      if (name) return `The vault rejected the transaction (${name}).`;
    }
    return e.shortMessage || e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

