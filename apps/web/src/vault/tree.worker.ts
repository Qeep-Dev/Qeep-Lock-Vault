/*
 * Derives the 1,024 one-time public keys and the Merkle tree off the main thread (UF-04 step 1).
 * Input: a copy of the 32-byte seed. Output: progress messages, then the public tree only. The worker wipes its
 * copy of the seed and never sends it back.
 */
import { LEAVES, deriveLeaf, derivePubSeed, treeFromLeaves } from '@qeep/sdk';

type In = { seed: Uint8Array };
export type TreeWorkerOut =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; pubSeed: `0x${string}`; root: `0x${string}`; leaves: `0x${string}`[] }
  | { type: 'error'; message: string };

const post = (m: TreeWorkerOut) => (self as unknown as Worker).postMessage(m);

self.onmessage = (e: MessageEvent<In>) => {
  try {
    const seed = e.data.seed;
    const pubSeed = derivePubSeed(seed);
    const leaves: Uint8Array[] = [];
    for (let i = 0; i < LEAVES; i++) {
      leaves.push(deriveLeaf(seed, pubSeed, i));
      if ((i + 1) % 32 === 0) post({ type: 'progress', done: i + 1, total: LEAVES });
    }
    seed.fill(0);
    const tree = treeFromLeaves(pubSeed, leaves);
    post({ type: 'done', pubSeed: tree.pubSeed, root: tree.root, leaves: tree.levels[0] });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
