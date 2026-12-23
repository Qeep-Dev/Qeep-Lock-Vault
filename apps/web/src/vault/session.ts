/*
 * Unlocked Q-Key session (DR-18, Decided December 21, 2026). The plaintext seed lives only in this module's memory.
 * It is wiped after 15 minutes without user activity, when the tab is hidden by navigation away (pagehide), or on
 * an explicit lock. Nothing here is persisted.
 */
import { useSyncExternalStore } from 'react';
import { bytesToHex } from 'viem';
import { derivePubSeed, treeFromLeaves, type QKeyTree } from '@qeep/sdk';
import { WrongPassphraseError } from '@qeep/sdk/storage';
import { UserError } from './errors';
import { openBackup } from './passphrase';
import type { StoredQKey } from './qkey-store';

export const IDLE_LOCK_MS = 15 * 60 * 1000;

interface Unlocked {
  seed: Uint8Array;
  tree: QKeyTree;
}

const unlocked = new Map<string, Unlocked>();
const failures = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let wired = false;

function emit() {
  version++;
  for (const l of listeners) l();
}

function wipe(id?: string) {
  for (const [k, u] of unlocked) {
    if (id && k !== id) continue;
    u.seed.fill(0);
    unlocked.delete(k);
  }
  if (!unlocked.size && timer) {
    clearTimeout(timer);
    timer = null;
  }
  emit();
}

function touch() {
  if (!unlocked.size) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => wipe(), IDLE_LOCK_MS);
}

function wire() {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const) window.addEventListener(ev, touch, { passive: true });
  window.addEventListener('pagehide', () => wipe());
}

/** Thrown when the passphrase is wrong; `retryInMs` is the progressive delay before the next attempt (UF-05). */
export class UnlockError extends Error {
  constructor(
    message: string,
    readonly retryInMs: number,
  ) {
    super(message);
    this.name = 'UnlockError';
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function unlockQKey(k: StoredQKey, passphrase: string): Promise<void> {
  wire();
  const n = failures.get(k.id) ?? 0;
  if (n > 0) await sleep(Math.min(30_000, 1000 * 2 ** (n - 1)));
  let seed: Uint8Array;
  try {
    seed = (await openBackup(k.sealed, passphrase)).seed;
  } catch (e) {
    if (!(e instanceof WrongPassphraseError)) throw e;
    failures.set(k.id, n + 1);
    throw new UnlockError('That passphrase did not unlock this Q-Key.', Math.min(30_000, 1000 * 2 ** n));
  }
  if (bytesToHex(derivePubSeed(seed)).toLowerCase() !== k.pubSeed.toLowerCase()) {
    seed.fill(0);
    throw new UserError('The stored Q-Key is damaged. Restore it from your Q-Key backup.');
  }
  failures.delete(k.id);
  unlocked.set(k.id, { seed, tree: treeFromLeaves(k.pubSeed, k.leaves) });
  touch();
  emit();
}

/** Registers a seed that was just created or restored on this device, so setup does not ask for the passphrase twice. */
export function adoptUnlocked(id: string, seed: Uint8Array, tree: QKeyTree): void {
  wire();
  unlocked.set(id, { seed: seed.slice(), tree });
  touch();
  emit();
}

export const lockQKey = (id?: string): void => wipe(id);

/** The unlocked seed and tree, or null. Each use counts as activity. */
export function useUnlocked(id: string | null | undefined): Unlocked | null {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
  if (!id) return null;
  return unlocked.get(id) ?? null;
}

export function getUnlocked(id: string): Unlocked | null {
  const u = unlocked.get(id) ?? null;
  if (u) touch();
  return u;
}
