/*
 * Signed action digest (DR-15) and contract argument builders. The digest equals
 * QVault.hashAction(Action): keccak256(abi.encode(Action)) with every field static, in this order.
 * Context values (nonce, epochs) must be read directly from the chain right before signing (DR-04).
 */
import { encodeAbiParameters, getAddress, keccak256, type Address, type Hex } from 'viem';
import { ActionType, ChangeKind, DOMAIN_TAG, ETH, MAX_DELAY } from './constants';

export interface ActionContext {
  chainId: bigint;
  vault: Address;
  nonce: bigint;
  requestEpoch: bigint;
  keyEpoch: bigint;
}

export interface Action extends ActionContext {
  actionType: ActionType;
  asset: Address;
  to: Address;
  amount: bigint;
  delay: bigint;
  ref: bigint;
  /** keccak256 of the change payload; zero hash when the action has no payload. */
  dataHash: Hex;
  validUntil: bigint;
}

export const ZERO_HASH = '0x0000000000000000000000000000000000000000000000000000000000000000' as const;

const ACTION_ABI = [
  { type: 'bytes32' }, // domainTag
  { type: 'uint256' }, // chainId
  { type: 'address' }, // vault
  { type: 'uint64' }, // nonce
  { type: 'uint64' }, // requestEpoch
  { type: 'uint64' }, // keyEpoch
  { type: 'uint8' }, // actionType
  { type: 'address' }, // asset
  { type: 'address' }, // to
  { type: 'uint256' }, // amount
  { type: 'uint64' }, // delay
  { type: 'uint256' }, // ref
  { type: 'bytes32' }, // dataHash
  { type: 'uint64' }, // validUntil
] as const;

export function encodeAction(a: Action): Hex {
  return encodeAbiParameters(ACTION_ABI, [
    DOMAIN_TAG,
    a.chainId,
    a.vault,
    a.nonce,
    a.requestEpoch,
    a.keyEpoch,
    a.actionType,
    a.asset,
    a.to,
    a.amount,
    a.delay,
    a.ref,
    a.dataHash,
    a.validUntil,
  ]);
}

export const hashAction = (a: Action): Hex => keccak256(encodeAction(a));

const base = (ctx: ActionContext, validUntil: bigint): Omit<Action, 'actionType'> => ({
  ...ctx,
  asset: ETH,
  to: ETH,
  amount: 0n,
  delay: 0n,
  ref: 0n,
  dataHash: ZERO_HASH,
  validUntil,
});

export function requestAction(ctx: ActionContext, p: { asset: Address; to: Address; amount: bigint; delay: bigint }, validUntil: bigint): Action {
  if (p.amount <= 0n) throw new Error('amount must be positive');
  if (p.delay > MAX_DELAY) throw new Error('delay above the maximum');
  return { ...base(ctx, validUntil), actionType: ActionType.REQUEST, asset: getAddress(p.asset), to: getAddress(p.to), amount: p.amount, delay: p.delay };
}

export const cancelAction = (ctx: ActionContext, requestId: bigint, validUntil: bigint): Action => ({
  ...base(ctx, validUntil),
  actionType: ActionType.CANCEL,
  ref: requestId,
});

export const spillAction = (ctx: ActionContext, validUntil: bigint): Action => ({ ...base(ctx, validUntil), actionType: ActionType.SPILL });

export const queueChangeAction = (ctx: ActionContext, kind: ChangeKind, data: Hex, validUntil: bigint): Action => ({
  ...base(ctx, validUntil),
  actionType: ActionType.QUEUE_CHANGE,
  ref: BigInt(kind),
  dataHash: keccak256(data),
});

export const cancelChangeAction = (ctx: ActionContext, kind: ChangeKind, validUntil: bigint): Action => ({
  ...base(ctx, validUntil),
  actionType: ActionType.CANCEL_CHANGE,
  ref: BigInt(kind),
});

export const addAssetAction = (ctx: ActionContext, token: Address, validUntil: bigint): Action => ({
  ...base(ctx, validUntil),
  actionType: ActionType.ADD_ASSET,
  asset: getAddress(token),
});

/** Change payloads: abi.encode(address) for every kind except ROOT, which is abi.encode(bytes32 root, bytes32 pubSeed). */
export function encodeChangeData(kind: ChangeKind, value: Address | { root: Hex; pubSeed: Hex }): Hex {
  if (kind === ChangeKind.ROOT) {
    if (typeof value === 'string') throw new Error('ROOT change needs { root, pubSeed }');
    return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [value.root, value.pubSeed]);
  }
  if (typeof value !== 'string') throw new Error('address change needs an address');
  return encodeAbiParameters([{ type: 'address' }], [value]);
}

/** Leaf ranges: reserved leaves accept only these actions (DR-16, Proposal). */
export function allowedOnReservedLeaf(actionType: ActionType, ref: bigint): boolean {
  return (
    actionType === ActionType.SPILL ||
    actionType === ActionType.CANCEL ||
    actionType === ActionType.CANCEL_CHANGE ||
    (actionType === ActionType.QUEUE_CHANGE && ref === BigInt(ChangeKind.ROOT))
  );
}

/** Contract argument `QSig`. */
export interface QSig {
  leafIndex: number;
  sig: Hex[];
  proof: Hex[];
  validUntil: bigint;
}
