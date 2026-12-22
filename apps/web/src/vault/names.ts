/*
 * Vault names chosen by the user (UF-21). A name is a label in this browser only: it is not on the chain, not sent to
 * the server, and not in the Q-Key backup. Signing dialogs always show the vault address, never the name.
 */
import { useSyncExternalStore } from 'react';
import { LIVE_NETWORK } from './chain';

export const MAX_NAME = 32;
const EVENT = 'qeep:vault-name';
const key = (vault: string) => `qeep:vault-name:${LIVE_NETWORK?.chain.id}:${vault.toLowerCase()}`;

/** One line of visible text: no control or direction-changing characters, single spaces, at most 32 characters. */
export function cleanName(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim();
  return [...s].slice(0, MAX_NAME).join('').trim();
}

export function readName(vault: string): string {
  try {
    return cleanName(localStorage.getItem(key(vault)) ?? '');
  } catch {
    return '';
  }
}

const compare = (s: string) => cleanName(s).normalize('NFKC').toLowerCase();

/** Another vault on this device and network that already uses the name (letter case ignored), or null. */
export function nameHolder(raw: string, except?: string): string | null {
  const want = compare(raw);
  if (!want) return null;
  const prefix = key('');
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix)) continue;
      const vault = k.slice(prefix.length);
      if (vault !== except?.toLowerCase() && compare(localStorage.getItem(k) ?? '') === want) return vault;
    }
  } catch {
    /* storage blocked: no names to collide with */
  }
  return null;
}

/** Saves the name, or removes it when empty. Returns false when the name is taken or this browser does not store it. */
export function saveName(vault: string, raw: string): boolean {
  const name = cleanName(raw);
  if (nameHolder(name, vault)) return false;
  try {
    if (name) localStorage.setItem(key(vault), name);
    else localStorage.removeItem(key(vault));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(EVENT));
  return true;
}

function subscribe(fn: () => void) {
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener('storage', fn);
  };
}

/** The vault's name on this device, or an empty string. */
export const useVaultName = (vault: string | undefined): string =>
  useSyncExternalStore(
    subscribe,
    () => (vault ? readName(vault) : ''),
    () => '',
  );
