/*
 * Enum encodings of contracts/src/QTypes.sol (Solidity enums are not part of the ABI). Index = on-chain value.
 * Checked against the compiled contracts by test/abi.test.ts and by the anvil integration test in
 * services/indexer. Names match the Phase 2 database values.
 */
export const CHANGE_KIND_BY_ID = ['BACKUP', 'ROOT', 'TK_ADD', 'TK_REMOVE', 'CANCEL_ADDR', 'ASSET_REMOVE'] as const;
export const CANCEL_VIA_BY_ID = ['qkey', 'cancel_addr'] as const;
export const LEAF_ACTION_BY_ID = ['REQUEST', 'CANCEL', 'SPILL', 'QUEUE_CHANGE', 'CANCEL_CHANGE', 'ADD_ASSET'] as const;
export const REQUEST_STATUS_BY_ID = ['none', 'pending', 'cancelled', 'executed'] as const;
