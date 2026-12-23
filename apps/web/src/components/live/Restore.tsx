'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import type { Address, Hex } from 'viem';
import { LeafJournal, StaleKeyError, syncAfterRestore, viemVaultReader, type JournalState } from '@qeep/sdk';
import { WrongPassphraseError, type QKeyBackupV1 } from '@qeep/sdk/storage';
import { LIVE_NETWORK } from '@/vault/chain';
import { UserError, explainError } from '@/vault/errors';
import { journalFor } from '@/vault/actions';
import { getQKey, idbJournalStore, putQKey, qkeyId, type StoredQKey } from '@/vault/qkey-store';
import { findRotatedRoot, findVaultsByRoot } from '@/vault/reads';
import { adoptUnlocked } from '@/vault/session';
import { readClient } from '@/vault/wagmi';
import type { TreeWorkerOut } from '@/vault/tree.worker';
import { treeFromLeaves } from '@qeep/sdk';
import { APPROVED } from './copy';
import { NetworkBanners, short, when } from './kit';
import { openBackup } from '@/vault/passphrase';
import { Loader } from './Loader';
import { PassphraseInput } from './PassphraseInput';
import { vaultHref } from './LiveHome';

/** Derives the public tree from a seed in the worker. */
function deriveInWorker(seed: Uint8Array, onProgress: (pct: number) => void): Promise<{ root: Hex; pubSeed: Hex; leaves: Hex[] }> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('../../vault/tree.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<TreeWorkerOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(Math.round((m.done / m.total) * 100));
      if (m.type === 'done') {
        w.terminate();
        resolve({ root: m.root, pubSeed: m.pubSeed, leaves: m.leaves });
      }
      if (m.type === 'error') {
        w.terminate();
        reject(new UserError('We couldn’t open this Q-Key on this device. Reload the page, then try again.'));
      }
    };
    w.postMessage({ seed: seed.slice() });
  });
}

/** Merge two journals for the same tree: every leaf either one ever reserved stays excluded (DR-05). */
function mergeJournal(a: JournalState | null, b: JournalState | null, root: Hex, keyEpoch: bigint): JournalState {
  const base = LeafJournal.initial(root, keyEpoch);
  const byLeaf = new Map<number, JournalState['entries'][number]>();
  for (const j of [a, b]) {
    if (!j || j.root.toLowerCase() !== root.toLowerCase() || j.keyEpoch !== keyEpoch.toString()) continue;
    base.floor = Math.max(base.floor, j.floor);
    for (const e of j.entries) {
      const prev = byLeaf.get(e.leafIndex);
      if (!prev || prev.status !== 'confirmed') byLeaf.set(e.leafIndex, e.status === 'signed' || e.status === 'reserved' ? { ...e, status: 'expired' } : e);
    }
  }
  base.entries = [...byLeaf.values()].sort((x, y) => x.leafIndex - y.leafIndex);
  return base;
}

/** /app/restore (UF-06). */
export function Restore() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [found, setFound] = useState<Address[] | null>(null);

  async function onRestore(e: React.FormEvent) {
    e.preventDefault();
    const f = fileRef.current?.files?.[0];
    if (!f) return setErr('Choose your Q-Key backup file.');
    if (!LIVE_NETWORK) return;
    setErr('');
    setFound(null);
    let seed: Uint8Array | null = null;
    try {
      setBusy('Decrypting the Q-Key backup…');
      const text = await f.text();
      let file: QKeyBackupV1;
      try {
        file = JSON.parse(text);
      } catch {
        throw new UserError('This file is not a Q-Key backup.');
      }
      if (!file || typeof file !== 'object') throw new UserError('This file is not a Q-Key backup.');
      const secret = await openBackup(file, pass);
      seed = secret.seed;
      setBusy('Deriving 1,024 one-time keys (0%)');
      const tree = await deriveInWorker(seed, (p) => setBusy(`Deriving 1,024 one-time keys (${p}%)`));
      setBusy('Looking up vaults that use this Q-Key…');
      let vaults = await findVaultsByRoot(tree.root);
      if (!vaults.length) {
        const rotated = await findRotatedRoot(tree.root, tree.pubSeed);
        vaults = rotated.filter((r) => r.effectiveAt === null).map((r) => r.vault);
        const queued = rotated.find((r) => r.effectiveAt !== null);
        if (!vaults.length && queued) {
          setErr(`This is the new Q-Key of vault ${short(queued.vault)}. It becomes active on ${when(queued.effectiveAt!)}. Until then, use the current Q-Key; restore this file after that date.`);
          return;
        }
      }
      if (!vaults.length) {
        setErr('No vault uses this Q-Key on this network.');
        return;
      }
      setBusy('Syncing one-time keys from the chain…');
      const id = qkeyId(LIVE_NETWORK.chain.id, tree.root);
      const reader = viemVaultReader(readClient(), vaults[0]);
      const chain = await reader.state();
      const existing = await getQKey(id);
      const store = idbJournalStore(id);
      // Signed-but-unsent payloads from either source are treated as used: never re-signed (DR-05, DR-06).
      await store.save(mergeJournal(await store.load(), secret.journal, tree.root, chain.keyEpoch));
      const rec: StoredQKey = {
        id,
        chainId: LIVE_NETWORK.chain.id,
        root: tree.root,
        pubSeed: tree.pubSeed,
        leaves: tree.leaves,
        keyEpoch: chain.keyEpoch.toString(),
        sealed: file,
        status: 'deployed',
        vaults: [...new Set([...(existing?.vaults ?? []), ...vaults])],
        backupConfirmedAt: existing?.backupConfirmedAt ?? new Date().toISOString(),
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      await putQKey(rec);
      const tr = treeFromLeaves(tree.pubSeed, tree.leaves);
      for (const v of vaults) await syncAfterRestore(viemVaultReader(readClient(), v), journalFor(rec), tr);
      adoptUnlocked(id, seed, tr);
      setFound(vaults);
    } catch (x) {
      if (x instanceof WrongPassphraseError) setErr('The passphrase is wrong or the file is damaged.');
      else if (x instanceof StaleKeyError) setErr('This Q-Key is no longer the active key of its vault. The root was rotated; restore the newer Q-Key backup.');
      else setErr(explainError(x));
    } finally {
      seed?.fill(0);
      setBusy('');
      setPass('');
    }
  }

  return (
    <>
      <NetworkBanners />
      <header className="view__head" style={{ marginBottom: 16 }}>
        <h1 id="viewTitle" tabIndex={-1}>
          Restore from Q-Key backup
        </h1>
        <p>Use your encrypted Q-Key backup file and its passphrase. The file is decrypted in this browser only.</p>
      </header>
      <p className="note note--warn" style={{ marginBottom: 16 }}>
        <b>{APPROVED.oneDevice}</b> Treat the old device as inactive. This device skips ahead of every key the backup or the chain has used.
      </p>
      <form className="card" onSubmit={onRestore} noValidate aria-labelledby="rT">
        <h2 className="card__title" id="rT">
          Q-Key backup
        </h2>
        <div className="field">
          <label className="field__label" htmlFor="rf">
            Q-Key backup file
          </label>
          <input className="input" id="rf" type="file" accept="application/json,.json" ref={fileRef} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="rp">
            Passphrase
          </label>
          <PassphraseInput id="rp" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
        </div>
        {err && (
          <p className="field__error" role="alert">
            {err}
          </p>
        )}
        {busy && (
          <Loader size="card" title={busy} pct={/\((\d+)%\)/.test(busy) ? Number(/\((\d+)%\)/.exec(busy)![1]) : undefined} />
        )}
        <div className="formfoot">
          <a className="btn btn--quiet btn--sm" href="/app">
            Cancel
          </a>
          <button className="btn btn--navy" type="submit" disabled={!!busy}>
            Restore Q-Key
          </button>
        </div>
      </form>
      {found && (
        <section className="card" style={{ marginTop: 16 }} role="status" aria-labelledby="fT">
          <h2 className="card__title" id="fT">
            Q-Key restored
          </h2>
          <ul className="roles">
            {found.map((v) => (
              <li className="role" key={v}>
                <div className="role__who">
                  <div>
                    <b className="num">{short(v)}</b>
                    <p>This Q-Key controls this vault.</p>
                  </div>
                </div>
                <Link className="btn btn--navy btn--sm" href={vaultHref(v)}>
                  Open vault
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
