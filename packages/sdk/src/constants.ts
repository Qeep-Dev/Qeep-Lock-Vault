/*
 * Protocol constants shared with contracts/src/QTypes.sol. Any change here must be mirrored in Solidity
 * and the shared test vectors must be regenerated (pnpm --filter @qeep/sdk gen-vectors).
 */
import { keccak256, toBytes } from 'viem';

export const TREE_HEIGHT = 10;
export const LEAVES = 1 << TREE_HEIGHT; // 1024 one-time keys per Q-Key tree
export const WOTS_W = 16;
export const WOTS_LEN1 = 64; // 256-bit digest in base-16 digits
export const WOTS_LEN2 = 3; // checksum digits
export const WOTS_LEN = WOTS_LEN1 + WOTS_LEN2; // 67 chains
export const RESERVED_LEAVES = 8; // DR-16 (Proposal): last 8 leaves only for SPILL, CANCEL, CANCEL_CHANGE, QUEUE_CHANGE(ROOT)
export const FIRST_RESERVED_LEAF = LEAVES - RESERVED_LEAVES;
export const LOW_KEYS_WARNING = 64; // DR-16: UI warns when this many keys or fewer remain

export const MIN_DRIP = 3600n; // DR-12
export const MAX_DELAY = 7n * 24n * 3600n; // DR-12, also the delay of sensitive changes
export const TK_MAX_EXT = 8n * 3600n; // DR-13
export const MAX_TIMEKEEPERS = 3;
export const MAX_ASSETS = 16; // DR-14, ETH included

/** Restore safety gap above the highest known used leaf (DR-06). */
export const RESTORE_LEAF_GAP = 16;

export const DOMAIN_TAG = keccak256(toBytes('QEEP.v1'));

/** Hash address types (DR-15 tweakable hash). */
export const ADRS_CHAIN = 0;
export const ADRS_LEAF = 1;
export const ADRS_NODE = 2;

/** Mirrors `QTypes.ActionType`. Values are part of the signed digest and of the LeafUsed event. */
export const ActionType = { REQUEST: 0, CANCEL: 1, SPILL: 2, QUEUE_CHANGE: 3, CANCEL_CHANGE: 4, ADD_ASSET: 5 } as const;
export type ActionType = (typeof ActionType)[keyof typeof ActionType];

/** Mirrors `QTypes.ChangeKind`. */
export const ChangeKind = { BACKUP: 0, ROOT: 1, TK_ADD: 2, TK_REMOVE: 3, CANCEL_ADDR: 4, ASSET_REMOVE: 5 } as const;
export type ChangeKind = (typeof ChangeKind)[keyof typeof ChangeKind];

export const ETH = '0x0000000000000000000000000000000000000000' as const;
