import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanName, nameHolder, readName, saveName } from './names';

describe('cleanName', () => {
  it('trims, joins lines, and limits the length by characters', () => {
    expect(cleanName('  My \n  savings ')).toBe('My savings');
    expect([...cleanName('🔐'.repeat(40))]).toHaveLength(32);
    expect(cleanName('   ')).toBe('');
  });
  it('removes invisible and direction-changing characters', () => {
    expect(cleanName('Sav\u202Eings\u200B\u0007')).toBe('Savings');
  });
});

describe('unique names', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('refuses a name another vault uses, and lets a vault keep its own', () => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() {
        return m.size;
      },
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    expect(saveName('0xAA', 'Savings')).toBe(true);
    expect(nameHolder(' savings ')).toBe('0xaa');
    expect(saveName('0xBB', 'SAVINGS')).toBe(false);
    expect(readName('0xBB')).toBe('');
    expect(saveName('0xAA', 'savings')).toBe(true); // its own name in another letter case
    expect(saveName('0xAA', '')).toBe(true);
    expect(saveName('0xBB', 'Savings')).toBe(true); // free again
    expect(nameHolder('')).toBeNull();
  });
});
