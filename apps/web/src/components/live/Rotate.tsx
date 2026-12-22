'use client';

import { useState } from 'react';
import { ChangeKind, LEAVES, LOW_KEYS_WARNING, MAX_DELAY, encodeChangeData } from '@qeep/sdk';
import type { StoredQKey } from '@/vault/qkey-store';
import type { VaultSnapshot } from '@/vault/reads';
import type { AuthorizeRequest } from './AuthorizeDialog';
import { duration, short, when } from './kit';
import { NewQKey } from './NewQKey';

/**
 * "Rotate Q-Key root" (UF-16): create and back up a new Q-Key, then queue the root change with the current one. The
 * device keeps both until the change applies; VaultApp switches to the new Q-Key when the chain does.
 *
 * A prepared Q-Key is offered only while its key epoch is the vault's next one. Once another root has applied in
 * between, it might have been active already, and queueing it again could reuse one-time keys.
 */
export function Rotate({ snap, now, keys, qkActive, ask, onPrepared }: { snap: VaultSnapshot; now: bigint; keys: StoredQKey[]; qkActive: boolean; ask: (r: AuthorizeRequest) => void; onPrepared: () => void }) {
  const [creating, setCreating] = useState(false);
  const nextEpoch = snap.config.keyEpoch + 1n;
  const pending = snap.pending.find((p) => p.name === 'ROOT' && !p.inEffect);
  const prepared = keys.find((k) => k.status === 'rotating' && BigInt(k.keyEpoch) === nextEpoch && k.root.toLowerCase() !== snap.config.root.toLowerCase());
  const pendingHere = pending && keys.some((k) => k.root.toLowerCase() === pending.value.toLowerCase());

  const queue = (k: StoredQKey) =>
    ask({
      intent: { type: 'queueChange', kind: ChangeKind.ROOT, data: encodeChangeData(ChangeKind.ROOT, { root: k.root, pubSeed: k.pubSeed }) },
      title: 'Rotate the Q-Key root?',
      rows: [
        { k: 'Change', v: 'Q-Key root' },
        { k: 'Current root', v: <span className="num">{short(snap.config.root)}</span> },
        { k: 'New root', v: <span className="num">{short(k.root)}</span> },
        { k: 'Applies after', v: duration(MAX_DELAY) },
      ],
      note: 'Until it applies, the current Q-Key keeps authorizing vault actions. You can cancel the change before then.',
      label: 'Change queued: Q-Key root',
    });

  return (
    <section className="card" id="rotate" aria-labelledby="rtT" style={{ marginTop: 16 }} data-testid="rotate">
      <h2 className="card__title" id="rtT">
        Rotate Q-Key root
      </h2>
      <p className="card__sub">
        Replaces your Q-Key with a new one that has {LEAVES.toLocaleString('en-US')} fresh one-time keys. The change applies after {duration(MAX_DELAY)}.
        {snap.keysLeft > LOW_KEYS_WARNING && ` You have ${snap.keysLeft.toLocaleString('en-US')} keys left, so there is no hurry.`}
      </p>
      {pending ? (
        <>
          <p className="note note--ok" role="status">
            <b>New Q-Key queued.</b> <span className="num">{short(pending.value)}</span> applies in {duration(pending.effectiveAt - now)} ({when(pending.effectiveAt)}). Until then, the current Q-Key keeps authorizing vault actions. Keep both
            Q-Key backups and passphrases.
          </p>
          {!pendingHere && (
            <p className="note note--warn" style={{ marginTop: 10 }}>
              <b>The new Q-Key is not on this device.</b> If you do not have its backup and passphrase, cancel this change under Pending changes. After it applies, the current Q-Key stops working.
            </p>
          )}
        </>
      ) : creating ? (
        <>
          <NewQKey
            keyEpoch={nextEpoch}
            status="rotating"
            vaults={[snap.address]}
            onReady={(k) => {
              setCreating(false);
              onPrepared();
              queue(k);
            }}
          />
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => setCreating(false)}>
            Stop
          </button>
        </>
      ) : (
        <>
          {prepared && (
            <p className="note" role="status">
              <b>A new Q-Key is ready on this device.</b> <span className="num">{short(prepared.root)}</span> is backed up, but the change is not queued yet.
            </p>
          )}
          <div className="formfoot" style={{ justifyContent: 'flex-start' }}>
            {prepared && (
              <button className="btn btn--navy btn--sm" type="button" disabled={!qkActive} onClick={() => queue(prepared)}>
                Queue the rotation
              </button>
            )}
            <button className={'btn btn--sm ' + (prepared ? 'btn--quiet' : 'btn--line')} type="button" disabled={!qkActive} onClick={() => setCreating(true)}>
              {prepared ? 'Create a different Q-Key' : 'Rotate Q-Key root'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
