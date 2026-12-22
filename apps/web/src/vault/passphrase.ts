/*
 * Generated Q-Key passphrases (DR-18 detail, user approval December 22, 2026). Seven words from the BIP-39 English
 * list (2,048 words, 11 bits each) give about 77 bits of entropy, which keeps an offline guess against a stolen
 * Q-Key backup file out of reach even before Argon2id slows each guess down. Words come from the platform CSPRNG;
 * 2,048 is a power of two, so masking 11 bits has no modulo bias. The words are separated by
 * spaces and shown as a numbered list, like wallet recovery phrases (Product Owner request, December 22, 2026). The
 * first release joined them with hyphens, so `openBackup` accepts either separator for generated passphrases.
 */
import { importBackup, WrongPassphraseError } from '@qeep/sdk/storage';
import { wordlist } from '@scure/bip39/wordlists/english';

export const GENERATED_WORDS = 7;
export const GENERATED_BITS = GENERATED_WORDS * 11;

export function generatePassphrase(words = GENERATED_WORDS): string {
  if (wordlist.length !== 2048) throw new Error('unexpected wordlist');
  const r = globalThis.crypto.getRandomValues(new Uint16Array(words));
  return Array.from(r, (x) => wordlist[x & 2047]).join(' ');
}

/**
 * Passphrases to try for what the user typed: the exact text first. When it is a generated passphrase (seven words
 * from the list, any case, separated by spaces or hyphens, with or without list numbers), also its two canonical forms.
 */
export function passphraseCandidates(typed: string): string[] {
  const words = typed
    .toLowerCase()
    .split(/[\s-]+/)
    .filter((w) => w && !/^\d+[.)]?$/.test(w));
  if (words.length !== GENERATED_WORDS || !words.every((w) => wordlist.includes(w))) return [typed];
  return [...new Set([typed, words.join(' '), words.join('-')])];
}

/** `importBackup` that accepts either separator of a generated passphrase. Throws WrongPassphraseError when none fits. */
export async function openBackup(...[file, typed]: Parameters<typeof importBackup>): ReturnType<typeof importBackup> {
  for (const p of passphraseCandidates(typed)) {
    try {
      return await importBackup(file, p);
    } catch (e) {
      if (!(e instanceof WrongPassphraseError)) throw e;
    }
  }
  throw new WrongPassphraseError();
}
