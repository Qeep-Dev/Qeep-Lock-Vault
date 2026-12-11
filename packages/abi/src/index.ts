// Compiled QEEP contract interfaces (DR-37). Generated ABI plus hand-written enum encodings.
import type { AbiEvent } from 'viem';
import { qVaultAbi, qVaultFactoryAbi } from './generated';

export { qVaultAbi, qVaultFactoryAbi, qVaultFactoryBytecode } from './generated';
export * from './enums';

const events = (abi: readonly { type: string }[]) => abi.filter((x): x is AbiEvent => x.type === 'event');

/** Events the indexer reads from the factory (VaultCreated only; admin events are not indexed). */
export const FACTORY_EVENTS = events(qVaultFactoryAbi).filter((e) => e.name === 'VaultCreated');
/** Events emitted by vault clones. */
export const VAULT_EVENTS = events(qVaultAbi);
