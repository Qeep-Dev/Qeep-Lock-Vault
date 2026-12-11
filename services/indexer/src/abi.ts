/*
 * Event ABI used by the indexer. Since Phase 3 (DR-29 reconciled, DR-37) the events come from the compiled
 * contracts through @qeep/abi; enum encodings are mirrored in @qeep/abi/src/enums.ts and verified against a
 * real deployment by test/anvil.test.ts. Decoding stays isolated in decode.ts.
 */
import { CANCEL_VIA_BY_ID, CHANGE_KIND_BY_ID, FACTORY_EVENTS as COMPILED_FACTORY_EVENTS, LEAF_ACTION_BY_ID, VAULT_EVENTS as COMPILED_VAULT_EVENTS } from '@qeep/abi';
import { parseAbi, toEventSelector, type AbiEvent } from 'viem';

export const FACTORY_EVENTS: readonly AbiEvent[] = COMPILED_FACTORY_EVENTS;
export const VAULT_EVENTS: readonly AbiEvent[] = COMPILED_VAULT_EVENTS;

/** Standard ERC-20 Transfer, used for the erc20_in stream (deposits into vaults). */
export const ERC20_EVENTS = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)']);

export const topic0 = (abi: readonly AbiEvent[]) => abi.map((e) => toEventSelector(e));

export { CHANGE_KIND_BY_ID, CANCEL_VIA_BY_ID, LEAF_ACTION_BY_ID };
