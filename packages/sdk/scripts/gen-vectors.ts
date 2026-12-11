/*
 * Writes the shared cross-language test vectors (EV-05) read by the Vitest suite and by the Foundry tests.
 * The seeds are PUBLIC TEST SEEDS derived from fixed strings. They protect nothing and must never hold assets.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bytesToHex, keccak256, toBytes, type Address } from 'viem';
import { ChangeKind, ETH } from '../src/constants';
import { deriveTree, proof } from '../src/keys';
import {
  addAssetAction,
  cancelAction,
  cancelChangeAction,
  encodeAction,
  encodeChangeData,
  hashAction,
  queueChangeAction,
  requestAction,
  spillAction,
  type Action,
  type ActionContext,
} from '../src/message';
import { sign } from '../src/wots';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-vectors');
mkdirSync(out, { recursive: true });

export const TEST_SEEDS = {
  a: toBytes(keccak256(toBytes('QEEP public test seed A - never use for real assets'))),
  b: toBytes(keccak256(toBytes('QEEP public test seed B - never use for real assets'))),
};

const trees = Object.fromEntries(Object.entries(TEST_SEEDS).map(([k, seed]) => [k, deriveTree(seed)]));

for (const [k, tree] of Object.entries(trees)) {
  const seed = TEST_SEEDS[k as 'a' | 'b'];
  writeFileSync(
    join(out, `qkey-${k}.json`),
    JSON.stringify({ note: 'PUBLIC TEST VECTOR, never use for real assets', seed: bytesToHex(seed), pubSeed: tree.pubSeed, root: tree.root, leaves: tree.levels[0] }, null, 1),
  );
}

const ctx: ActionContext = { chainId: 31337n, vault: '0x1111111111111111111111111111111111111111', nonce: 7n, requestEpoch: 2n, keyEpoch: 1n };
const token: Address = '0x2222222222222222222222222222222222222222';
const to: Address = '0x3333333333333333333333333333333333333333';
const validUntil = 1_900_000_000n;
const actions: [string, Action][] = [
  ['request-eth', requestAction(ctx, { asset: ETH, to, amount: 10n ** 18n, delay: 86_400n }, validUntil)],
  ['request-token', requestAction(ctx, { asset: token, to, amount: 123_456_789n, delay: 3_600n }, validUntil)],
  ['cancel', cancelAction(ctx, 42n, validUntil)],
  ['spill', spillAction(ctx, validUntil)],
  ['queue-backup', queueChangeAction(ctx, ChangeKind.BACKUP, encodeChangeData(ChangeKind.BACKUP, to), validUntil)],
  ['queue-root', queueChangeAction(ctx, ChangeKind.ROOT, encodeChangeData(ChangeKind.ROOT, { root: trees.b.root, pubSeed: trees.b.pubSeed }), validUntil)],
  ['cancel-change', cancelChangeAction(ctx, ChangeKind.TK_ADD, validUntil)],
  ['add-asset', addAssetAction(ctx, token, validUntil)],
];

const leafFor = [0, 1, 513, 1022, 77, 1015, 1016, 1023];
const cases = actions.map(([name, a], i) => {
  const digest = hashAction(a);
  const leafIndex = leafFor[i];
  return {
    name,
    action: {
      chainId: a.chainId.toString(),
      vault: a.vault,
      nonce: a.nonce.toString(),
      requestEpoch: a.requestEpoch.toString(),
      keyEpoch: a.keyEpoch.toString(),
      actionType: a.actionType,
      asset: a.asset,
      to: a.to,
      amount: a.amount.toString(),
      delay: a.delay.toString(),
      ref: a.ref.toString(),
      dataHash: a.dataHash,
      validUntil: a.validUntil.toString(),
    },
    encoded: encodeAction(a),
    digest,
    leafIndex,
    sig: sign(TEST_SEEDS.a, trees.a.pubSeed, leafIndex, digest),
    proof: proof(trees.a, leafIndex),
  };
});

writeFileSync(join(out, 'actions.json'), JSON.stringify({ note: 'PUBLIC TEST VECTOR, signed with test seed A', root: trees.a.root, pubSeed: trees.a.pubSeed, cases }, null, 1));
console.log(`wrote test vectors to ${out}: root A ${trees.a.root}, root B ${trees.b.root}`);
