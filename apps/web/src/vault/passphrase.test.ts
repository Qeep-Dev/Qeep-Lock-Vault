import { describe, expect, it } from 'vitest';
import { wordlist } from '@scure/bip39/wordlists/english';
import { LeafJournal } from '@qeep/sdk';
import { exportBackup } from '@qeep/sdk/storage';
import { GENERATED_BITS, generatePassphrase, openBackup, passphraseCandidates } from './passphrase';

describe('generated Q-Key passphrase', () => {
  it('has 7 space-separated words from the BIP-39 English list (77 bits)', () => {
    const p = generatePassphrase();
    const words = p.split(' ');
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

describe('opening with a generated passphrase', () => {
  const words = wordlist.slice(10, 17);
  it('accepts either separator, any case, and list numbers; leaves other passphrases exact', () => {
    const both = [words.join(' '), words.join('-')];
    for (const t of [...both, words.join('  ').toUpperCase(), words.map((w, i) => `${i + 1}. ${w}`).join('\n')]) expect(passphraseCandidates(t)).toEqual(expect.arrayContaining(both));
    expect(passphraseCandidates('My-own passphrase ')).toEqual(['My-own passphrase ']);
  });
  it('opens a backup sealed with the older hyphen format when typed with spaces, and rejects wrong words', async () => {
    const seed = new Uint8Array(32).fill(5);
    const file = await exportBackup({ seed, keyEpoch: 0n, journal: LeafJournal.initial(`0x${'11'.repeat(32)}`, 0n) }, words.join('-'), { chainId: 46630 });
    expect((await openBackup(file, words.join(' '))).seed).toEqual(seed);
    await expect(openBackup(file, wordlist.slice(20, 27).join(' '))).rejects.toMatchObject({ name: 'WrongPassphraseError' });
  });
});
