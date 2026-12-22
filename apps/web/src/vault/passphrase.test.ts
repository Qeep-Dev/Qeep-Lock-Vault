import { describe, expect, it } from 'vitest';
import { wordlist } from '@scure/bip39/wordlists/english';
import { GENERATED_BITS, generatePassphrase } from './passphrase';

describe('generated Q-Key passphrase', () => {
  it('has 7 hyphen-joined words from the BIP-39 English list (77 bits)', () => {
    const p = generatePassphrase();
    const words = p.split('-');
    expect(words).toHaveLength(7);
    for (const w of words) expect(wordlist).toContain(w);
    expect(GENERATED_BITS).toBe(77);
    expect(p.length).toBeGreaterThanOrEqual(12);
  });
  it('differs between calls', () => {
    const set = new Set(Array.from({ length: 50 }, () => generatePassphrase()));
    expect(set.size).toBe(50);
  });
});
