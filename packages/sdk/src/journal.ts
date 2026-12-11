/*
 * Write-ahead leaf journal (DR-05, ARCHITECTURE.md section 4.7).
 *
 *   unused ──reserve (persisted before signing and broadcast)──► reserved ──signed──► signed ──tx lands──► confirmed
 *                                                                   └── tx failed / validUntil passed ──► expired (never reused)
 *
 * A leaf that has ever been reserved is never selected again for a different message. A retry of the same
 * message returns the stored payload byte for byte. All mutations run inside one lock so two tabs on the
 * same device cannot reserve the same leaf (use `webLock` in browsers).
 */
import type { Hex } from 'viem';
import { FIRST_RESERVED_LEAF, LEAVES, RESTORE_LEAF_GAP } from './constants';
import { allowedOnReservedLeaf, hashAction, type Action, type QSig } from './message';

export type EntryStatus = 'reserved' | 'signed' | 'confirmed' | 'expired';

export interface JournalEntry {
  leafIndex: number;
  digest: Hex;
  actionType: number;
  validUntil: string; // decimal, JSON-safe
  status: EntryStatus;
  sig?: Hex[];
  proof?: Hex[];
  txHash?: Hex;
  updatedAt: number;
}

export interface JournalState {
  version: 1;
  /** Root of the tree this journal belongs to; a different on-chain root means the Q-Key is stale. */
  root: Hex;
  keyEpoch: string;
  /** Lowest leaf the selector may use (raised by restore, DR-06). */
  floor: number;
  entries: JournalEntry[];
}

export interface JournalStore {
  load(): Promise<JournalState | null>;
  save(state: JournalState): Promise<void>;
}

export type LockFn = <T>(fn: () => Promise<T>) => Promise<T>;

/** In-process mutex. Browsers should pass `webLock` so separate tabs share the lock. */
export function memoryLock(): LockFn {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}

/** Web Locks API adapter (one lock per vault journal). */
export function webLock(name: string): LockFn {
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const locks = (globalThis as { navigator?: { locks?: { request(n: string, f: () => Promise<T>): Promise<T> } } }).navigator?.locks;
    if (!locks) throw new Error('Web Locks API unavailable');
    return locks.request(name, fn);
  };
}

export function memoryStore(initial: JournalState | null = null): JournalStore & { snapshot(): JournalState | null } {
  let state = initial ? structuredClone(initial) : null;
  return {
    async load() {
      return state ? structuredClone(state) : null;
    },
    async save(s) {
      state = structuredClone(s);
    },
    snapshot: () => (state ? structuredClone(state) : null),
  };
}

export class StaleKeyError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'StaleKeyError';
  }
}

export class NoLeafAvailableError extends Error {
  constructor() {
    super('No unused Q-Key leaf is available for this action');
    this.name = 'NoLeafAvailableError';
  }
}

export type IsLeafUsed = (leafIndex: number) => boolean | Promise<boolean>;

export class LeafJournal {
  constructor(
    private readonly store: JournalStore,
    private readonly lock: LockFn = memoryLock(),
  ) {}

  static initial(root: Hex, keyEpoch: bigint): JournalState {
    return { version: 1, root: root.toLowerCase() as Hex, keyEpoch: keyEpoch.toString(), floor: 0, entries: [] };
  }

  async state(): Promise<JournalState> {
    const s = await this.store.load();
    if (!s) throw new Error('journal not initialized');
    return s;
  }

  /** Highest leaf ever reserved on this device, or -1. */
  static maxReserved(s: JournalState): number {
    return s.entries.reduce((m, e) => Math.max(m, e.leafIndex), -1);
  }

  /**
   * Reserves a leaf for `action` and persists the reservation before returning (write-ahead).
   * Returns the existing entry when the same digest was reserved before (identical retry).
   */
  async reserve(action: Action, isUsedOnChain: IsLeafUsed): Promise<JournalEntry> {
    return this.lock(async () => {
      const s = await this.state();
      if (BigInt(s.keyEpoch) !== action.keyEpoch) throw new StaleKeyError(`journal key epoch ${s.keyEpoch} does not match action key epoch ${action.keyEpoch}`);
      const digest = hashAction(action);
      const existing = s.entries.find((e) => e.digest === digest && e.status !== 'expired');
      if (existing) return existing;
      const taken = new Set(s.entries.map((e) => e.leafIndex));
      const pick = async (from: number, to: number): Promise<number | null> => {
        for (let i = Math.max(from, s.floor); i < to; i++) if (!taken.has(i) && !(await isUsedOnChain(i))) return i;
        return null;
      };
      let leaf = await pick(0, FIRST_RESERVED_LEAF);
      if (leaf === null && allowedOnReservedLeaf(action.actionType, action.ref)) leaf = await pick(FIRST_RESERVED_LEAF, LEAVES);
      if (leaf === null) throw new NoLeafAvailableError();
      const entry: JournalEntry = {
        leafIndex: leaf,
        digest,
        actionType: action.actionType,
        validUntil: action.validUntil.toString(),
        status: 'reserved',
        updatedAt: Date.now(),
      };
      s.entries.push(entry);
      await this.store.save(s);
      return entry;
    });
  }

  async recordSigned(leafIndex: number, q: QSig): Promise<void> {
    await this.update(leafIndex, (e) => {
      if (e.status !== 'reserved' && e.status !== 'signed') throw new Error(`leaf ${leafIndex} is ${e.status}`);
      e.status = 'signed';
      e.sig = q.sig;
      e.proof = q.proof;
    });
  }

  async markConfirmed(leafIndex: number, txHash?: Hex): Promise<void> {
    await this.update(leafIndex, (e) => {
      e.status = 'confirmed';
      if (txHash) e.txHash = txHash;
    });
  }

  /** The leaf stays excluded forever; a new message needs a new leaf. */
  async markExpired(leafIndex: number): Promise<void> {
    await this.update(leafIndex, (e) => {
      if (e.status !== 'confirmed') e.status = 'expired';
    });
  }

  /** Stored payload for an identical retry, or null when not signed yet or expired. */
  async payload(digest: Hex): Promise<QSig | null> {
    const s = await this.state();
    const e = s.entries.find((x) => x.digest === digest && x.status === 'signed');
    return e?.sig && e.proof ? { leafIndex: e.leafIndex, sig: e.sig, proof: e.proof, validUntil: BigInt(e.validUntil) } : null;
  }

  async pending(): Promise<JournalEntry[]> {
    return (await this.state()).entries.filter((e) => e.status === 'reserved' || e.status === 'signed');
  }

  /** Restore floor (DR-06): next leaf strictly above max(onchainUsed, journalUsed) + RESTORE_LEAF_GAP. */
  async applyRestoreFloor(maxUsedOnChain: number): Promise<number> {
    return this.lock(async () => {
      const s = await this.state();
      const floor = Math.max(maxUsedOnChain, LeafJournal.maxReserved(s)) + RESTORE_LEAF_GAP + 1;
      s.floor = Math.max(s.floor, floor);
      await this.store.save(s);
      return s.floor;
    });
  }

  private async update(leafIndex: number, fn: (e: JournalEntry) => void): Promise<void> {
    await this.lock(async () => {
      const s = await this.state();
      const e = s.entries.find((x) => x.leafIndex === leafIndex);
      if (!e) throw new Error(`leaf ${leafIndex} is not in the journal`);
      fn(e);
      e.updatedAt = Date.now();
      await this.store.save(s);
    });
  }
}
