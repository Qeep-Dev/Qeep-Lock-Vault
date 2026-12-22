/*
 * Generated Q-Key passphrases (DR-18 detail, user approval December 22, 2026). Seven words from the BIP-39 English
 * list (2,048 words, 11 bits each) give about 77 bits of entropy, which keeps an offline guess against a stolen
 * Q-Key backup file out of reach even before Argon2id slows each guess down. Words come from the platform CSPRNG;
 * 2,048 is a power of two, so masking 11 bits has no modulo bias. The words are joined with hyphens so the result
 * is not mistaken for a 12- or 24-word wallet seed phrase.
 */
import { wordlist } from '@scure/bip39/wordlists/english';

export const GENERATED_WORDS = 7;
export const GENERATED_BITS = GENERATED_WORDS * 11;

export function generatePassphrase(words = GENERATED_WORDS): string {
  if (wordlist.length !== 2048) throw new Error('unexpected wordlist');
  const r = globalThis.crypto.getRandomValues(new Uint16Array(words));
  return Array.from(r, (x) => wordlist[x & 2047]).join('-');
}
