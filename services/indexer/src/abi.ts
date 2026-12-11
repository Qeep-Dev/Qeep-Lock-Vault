/*
 * PROVISIONAL event ABI (DR-29). Transcribed from ARCHITECTURE.md section 4.4, not from compiled
 * contracts. Phase 3 must replace these definitions with the compiled QVaultFactory/QVault ABI and
 * re-run the indexer tests. Every name, argument order, `indexed` flag, and enum value below is an
 * assumption until then. Decoding is isolated in decode.ts so the swap touches two files.
 */
import { parseAbi, toEventSelector, type AbiEvent } from 'viem';

export const FACTORY_EVENTS = parseAbi([
  'event VaultCreated(address indexed vault, bytes32 indexed root, address indexed creator, address backup, address cancelAddr, uint64 defaultDrip, address[] timekeepers)',
]);

export const VAULT_EVENTS = parseAbi([
  'event EthReceived(address indexed from, uint256 amount)',
  'event LeafUsed(uint32 indexed leafIndex, uint64 keyEpoch, uint8 action, uint64 nonce)',
  'event WithdrawRequested(uint256 indexed requestId, address indexed asset, address indexed to, uint256 amount, uint64 executeAfter, uint64 epoch)',
  'event WithdrawCancelled(uint256 indexed requestId, address by, uint8 via)',
  'event WithdrawFlagged(uint256 indexed requestId, address indexed timekeeper, uint64 newExecuteAfter)',
  'event WithdrawExecuted(uint256 indexed requestId, address indexed executor, uint256 amountSent)',
  'event Spilled(address indexed backup, uint64 newEpoch)',
  'event SpillAsset(address indexed asset, uint256 amount, bool ok)',
  'event ChangeQueued(uint8 indexed kind, bytes data, uint64 effectiveAt)',
  'event ChangeCancelled(uint8 indexed kind, address by)',
  'event ChangeApplied(uint8 indexed kind)',
  'event AssetAdded(address indexed token)',
]);

/** Standard ERC-20 Transfer, used for the erc20_in stream (deposits into vaults). Not provisional. */
export const ERC20_EVENTS = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)']);

export const topic0 = (abi: readonly AbiEvent[]) => abi.map((e) => toEventSelector(e));

/** Provisional enum mappings (ARCHITECTURE.md sections 4.3–4.5). */
export const CHANGE_KIND_BY_ID = ['BACKUP', 'ROOT', 'TK_ADD', 'TK_REMOVE', 'CANCEL_ADDR', 'ASSET_REMOVE'] as const;
export const CANCEL_VIA_BY_ID = ['qkey', 'cancel_addr'] as const;
export const LEAF_ACTION_BY_ID = ['REQUEST', 'CANCEL', 'SPILL', 'QUEUE_CHANGE', 'CANCEL_CHANGE', 'ADD_ASSET'] as const;
