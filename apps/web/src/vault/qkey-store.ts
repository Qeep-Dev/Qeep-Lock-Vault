/*
 * Q-Key storage on this device (DR-17, DR-18, UF-04..UF-06).
 *
 * IndexedDB database `qeep-live`:
 *   - `qkeys`    one record per Q-Key tree, keyed by `${chainId}:${root}`. The seed is sealed with the passphrase
 *                (Argon2id + AES-256-GCM, the same format as the Q-Key backup file). Leaves, root, and pubSeed are
 *                public data and are cached in clear so unlocking does not re-derive the tree.
 *   - `journals` the write-ahead leaf journal (DR-05), keyed the same way. It holds leaf indexes, digests, and
 *                signatures of messages the owner authorized; it never holds the seed.
 *   - `outbox`   signed contract calls that have not landed yet, keyed by digest, so a reload can show
 *                "Waiting for confirmation" and resend the identical payload (UF-08, XS-02).
 *
 * The plaintext seed exists only in memory while the Q-Key is unlocked (see session.ts).
 */
import type { Address, Hex } from 'viem';
import type { JournalState, JournalStore } from '@qeep/sdk';
import type { QKeyBackupV1 } from '@qeep/sdk/storage';
import { UserError } from './errors';

/** `rotating`: created for a root change that has not applied yet (UF-16). `archived`: replaced by a rotation. */
export type QKeyStatus = 'not-deployed' | 'deploying' | 'deployed' | 'rotating' | 'archived';

/** Vault settings chosen during setup, kept so an interrupted setup can resume (UF-04). */
export interface SetupDraft {
  /** Name for the new vault (UF-21), moved to the name store once the address exists. */
  name?: string;
  defaultDrip: string; // seconds, decimal
  backup: Address;
  cancelAddr: Address | null;
  timekeepers: Address[];
}

export interface StoredQKey {
  id: string;
  chainId: number;
  root: Hex;
  pubSeed: Hex;
  leaves: Hex[];
  keyEpoch: string;
  sealed: QKeyBackupV1;
  status: QKeyStatus;
  vaults: Address[];
  draft?: SetupDraft;
  deployTx?: Hex;
  backupConfirmedAt?: string;
  createdAt: string;
}

const DB_NAME = 'qeep-live';
const DB_VERSION = 1;

type StoreName = 'qkeys' | 'journals' | 'outbox';

export const qkeyId = (chainId: number, root: Hex): string => `${chainId}:${root.toLowerCase()}`;

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB is unavailable in this browser'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('qkeys')) db.createObjectStore('qkeys', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('journals')) db.createObjectStore('journals');
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'digest' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
  dbp.catch(() => (dbp = null));
  return dbp;
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error ?? req.error ?? new Error('IndexedDB request failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      }),
  );
}

export const listQKeys = (): Promise<StoredQKey[]> => run<StoredQKey[]>('qkeys', 'readonly', (s) => s.getAll() as IDBRequest<StoredQKey[]>);
export const getQKey = (id: string): Promise<StoredQKey | undefined> => run<StoredQKey | undefined>('qkeys', 'readonly', (s) => s.get(id));
export const putQKey = (k: StoredQKey): Promise<IDBValidKey> => run('qkeys', 'readwrite', (s) => s.put(structuredClone(k)));

export async function updateQKey(id: string, fn: (k: StoredQKey) => void): Promise<StoredQKey> {
  const k = await getQKey(id);
  if (!k) throw new UserError('This Q-Key is not stored on this device. Restore it from your Q-Key backup.');
  fn(k);
  await putQKey(k);
  return k;
}

/**
 * Every Q-Key on this device linked to `vault`: during a root rotation both the current and the new one. The caller
 * picks the active one by comparing roots with the chain; before that is known, the deployed one comes first.
 */
export async function qkeysForVault(chainId: number, vault: Address): Promise<StoredQKey[]> {
  const v = vault.toLowerCase();
  const rank = (k: StoredQKey) => (k.status === 'deployed' ? 0 : k.status === 'rotating' ? 1 : 2);
  return (await listQKeys()).filter((k) => k.chainId === chainId && k.vaults.some((x) => x.toLowerCase() === v)).sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
}

/** Journal persistence for LeafJournal. Every save is one IndexedDB transaction (write-ahead, DR-05). */
export function idbJournalStore(id: string): JournalStore {
  return {
    load: () => run<JournalState | undefined>('journals', 'readonly', (s) => s.get(id)).then((x) => x ?? null),
    save: async (state) => {
      await run('journals', 'readwrite', (s) => s.put(structuredClone(state), id));
    },
  };
}

/** A Q-Key-signed call waiting to land. Bigints are stored as decimal strings. */
export interface OutboxItem {
  digest: Hex;
  qkeyId: string;
  vault: Address;
  leafIndex: number;
  functionName: string;
  /** JSON with bigints as { $big: "decimal" }. */
  args: string;
  label: string;
  validUntil: string;
  txHash?: Hex;
  createdAt: string;
}

export const listOutbox = (): Promise<OutboxItem[]> => run<OutboxItem[]>('outbox', 'readonly', (s) => s.getAll() as IDBRequest<OutboxItem[]>);
export const putOutbox = (o: OutboxItem): Promise<IDBValidKey> => run('outbox', 'readwrite', (s) => s.put(structuredClone(o)));
export const deleteOutbox = (digest: Hex): Promise<undefined> => run('outbox', 'readwrite', (s) => s.delete(digest));

export const encodeArgs = (args: unknown[]): string => JSON.stringify(args, (_k, v) => (typeof v === 'bigint' ? { $big: v.toString() } : v));
export const decodeArgs = (s: string): unknown[] =>
  JSON.parse(s, (_k, v) => (v && typeof v === 'object' && typeof v.$big === 'string' && Object.keys(v).length === 1 ? BigInt(v.$big) : v));
