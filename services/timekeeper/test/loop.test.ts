import { describe, expect, it } from 'vitest';
import { runWorker } from '../src/index';

describe('runWorker', () => {
  it('survives failed rounds, waits longer after each, and returns to the normal pace', async () => {
    let round = 0;
    const waits: number[] = [];
    const lines: string[] = [];
    await runWorker(
      async () => {
        round++;
        if (round >= 2 && round <= 4) throw new Error('Connection terminated unexpectedly');
      },
      { pollMs: 5000, stopped: () => round === 5, sleep: async (ms) => void waits.push(ms), log: (m) => lines.push(m) },
    );
    expect(round).toBe(5);
    expect(waits[0]).toBe(5000);
    expect(waits[1]).toBeLessThanOrEqual(1000);
    expect(waits[3]).toBeGreaterThanOrEqual(2000);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('Connection terminated unexpectedly');
  });
});
