'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Address, Hex } from 'viem';
import { LeafJournal, StaleKeyError, maxUsedOnChain, syncAfterRestore, viemVaultReader, type JournalState } from '@qeep/sdk';
import { WrongPassphraseError, backupChainId, type QKeyBackupV1 } from '@qeep/sdk/storage';
import { LIVE_NETWORK, networkName } from '@/vault/chain';
import { UserError, explainError } from '@/vault/errors';
import { journalFor } from '@/vault/actions';
import { getQKey, idbJournalStore, putQKey, qkeyId, type StoredQKey } from '@/vault/qkey-store';
import { findVaultsForRoot, type VaultMatch } from '@/vault/reads';
import { adoptUnlocked } from '@/vault/session';
import { readClient } from '@/vault/wagmi';
import type { TreeWorkerOut } from '@/vault/tree.worker';
import { treeFromLeaves } from '@qeep/sdk';
import { APPROVED } from './copy';
import { NetworkBanners, dripLabel, short, when } from './kit';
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

/** What a decrypted backup needs until the user has chosen its vault. The seed is wiped after that. */
interface Opened {
  file: QKeyBackupV1;
  seed: Uint8Array;
  journal: JournalState | null;
  tree: { root: Hex; pubSeed: Hex; leaves: Hex[] };
}

/** /app/restore (UF-06). */
export function Restore() {
  const fileRef = useRef<HTMLInputElement>(null);
  const opened = useRef<Opened | null>(null);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [matches, setMatches] = useState<VaultMatch[] | null>(null);
  const [queuedNote, setQueuedNote] = useState('');
  const [found, setFound] = useState<Address | null>(null);
  const chooseRef = useRef<HTMLHeadingElement>(null);

  const forget = () => {
    opened.current?.seed.fill(0);
    opened.current = null;
    setMatches(null);
  };
  useEffect(() => () => void opened.current?.seed.fill(0), []);
  useEffect(() => {
    if (matches) chooseRef.current?.focus();
  }, [matches]);

  function fail(x: unknown) {
    if (x instanceof WrongPassphraseError) setErr('The passphrase is wrong or the file is damaged.');
    else if (x instanceof StaleKeyError) setErr('This Q-Key is no longer the active key of its vault. The root was rotated; restore the newer Q-Key backup.');
    else setErr(explainError(x));
  }

  async function onRestore(e: React.FormEvent) {
    e.preventDefault();
    const f = fileRef.current?.files?.[0];
    if (!f) return setErr('Choose your Q-Key backup file.');
    if (!LIVE_NETWORK) return;
    setErr('');
    setFound(null);
    forget();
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
      // The chain id is part of the encrypted file's header, so an edited one does not decrypt.
      if (file.version === 1 && backupChainId(file) !== LIVE_NETWORK.chain.id)
        throw new UserError(`This Q-Key backup belongs to ${networkName(backupChainId(file))}. A Q-Key works on one network only, so it cannot be used on ${LIVE_NETWORK.name}.`);
      const secret = await openBackup(file, pass);
      seed = secret.seed;
      setBusy('Deriving 1,024 one-time keys (0%)');
      const tree = await deriveInWorker(seed, (p) => setBusy(`Deriving 1,024 one-time keys (${p}%)`));
      setBusy('Looking up vaults that use this Q-Key…');
      const { active, queued } = await findVaultsForRoot(tree.root, tree.pubSeed);
      const later = queued.map((q) => `This is the new Q-Key of vault ${short(q.vault)}. It becomes active on ${when(q.effectiveAt)}. Until then, use the current Q-Key; restore this file after that date.`);
      if (!active.length) {
        setErr(later[0] ?? 'No vault uses this Q-Key on this network.');
        return;
      }
      setQueuedNote(later.join(' '));
      opened.current = { file, seed, journal: secret.journal, tree };
      seed = null;
      setMatches(active);
    } catch (x) {
      fail(x);
    } finally {
      seed?.fill(0);
      setBusy('');
      setPass('');
    }
  }

  /** Stores the Q-Key for the vault the user recognized. The other matches are never opened with it. */
  async function onChoose(vault: Address) {
    const o = opened.current;
    if (!o || !LIVE_NETWORK || !matches) return;
    setErr('');
    setBusy('Syncing one-time keys from the chain…');
    try {
      const { tree } = o;
      const id = qkeyId(LIVE_NETWORK.chain.id, tree.root);
      const reader = viemVaultReader(readClient(), vault);
      const chain = await reader.state();
      const existing = await getQKey(id);
      const store = idbJournalStore(id);
      // Signed-but-unsent payloads from either source are treated as used: never re-signed (DR-05, DR-06).
      await store.save(mergeJournal(await store.load(), o.journal, tree.root, chain.keyEpoch));
      const rec: StoredQKey = {
        id,
        chainId: LIVE_NETWORK.chain.id,
        root: tree.root,
        pubSeed: tree.pubSeed,
        leaves: tree.leaves,
        keyEpoch: chain.keyEpoch.toString(),
        sealed: o.file,
        status: 'deployed',
        vaults: [vault],
        backupConfirmedAt: existing?.backupConfirmedAt ?? new Date().toISOString(),
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      const tr = treeFromLeaves(tree.pubSeed, tree.leaves);
      const journal = journalFor(rec);
      await syncAfterRestore(reader, journal, tr);
      // A key spent on any vault that names this Q-Key stays spent.
      for (const m of matches) if (m.vault !== vault) await journal.applyRestoreFloor(await maxUsedOnChain(viemVaultReader(readClient(), m.vault)));
      await putQKey(rec);
      adoptUnlocked(id, o.seed, tr);
      forget();
      setFound(vault);
    } catch (x) {
      fail(x);
    } finally {
      setBusy('');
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
      <form className="card" onSubmit={onRestore} noValidate aria-labelledby="rT" hidden={!!matches}>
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
      {matches && (
        <section className="card" style={{ marginTop: 16 }} aria-labelledby="mT" data-testid="vault-matches">
          <h2 className="card__title" id="mT" ref={chooseRef} tabIndex={-1}>
            Is this your vault?
          </h2>
          <p className="card__sub">Anyone can create a vault that names your Q-Key, with settings you did not choose. Continue only if you recognize the backup address: Emergency Spill sends everything there.</p>
          {matches.length > 1 && (
            <p className="note note--warn">
              <b>{matches.length} vaults name this Q-Key.</b> You created one of them at most. Compare the backup address and the creation date.
            </p>
          )}
          {queuedNote && <p className="note note--warn">{queuedNote}</p>}
          {matches.map((m) => (
            <div className="vmatch" key={m.vault} data-testid={`match-${m.vault.toLowerCase()}`}>
              <dl className="summary">
                <div>
                  <dt>Vault</dt>
                  <dd className="addr">{m.vault}</dd>
                </div>
                <div>
                  <dt>Backup address</dt>
                  <dd className="addr">{m.backup}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{new Date(Number(m.createdAt) * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</dd>
                </div>
                <div>
                  <dt>Created by wallet</dt>
                  <dd className="addr">{m.creator}</dd>
                </div>
                <div>
                  <dt>Cancel-only</dt>
                  <dd className="addr">{m.cancelAddr ?? 'None'}</dd>
                </div>
                <div>
                  <dt>Timekeepers</dt>
                  <dd>{m.timekeepers.length ? m.timekeepers.map((t) => <span key={t} className="addr" style={{ display: 'block' }}>{t}</span>) : 'None'}</dd>
                </div>
                <div>
                  <dt>Default Drip</dt>
                  <dd>{dripLabel(m.defaultDrip)}</dd>
                </div>
              </dl>
              <div className="formfoot">
                <button className="btn btn--navy btn--sm" type="button" disabled={!!busy} onClick={() => void onChoose(m.vault)}>
                  This is my vault
                </button>
              </div>
            </div>
          ))}
          {err && (
            <p className="field__error" role="alert">
              {err}
            </p>
          )}
          {busy && <Loader size="card" title={busy} />}
          <button
            className="btn btn--quiet btn--sm"
            type="button"
            disabled={!!busy}
            onClick={() => {
              forget();
              setErr('Nothing was restored. Do not send funds to a vault you do not recognize.');
            }}
          >
            {matches.length > 1 ? 'None of these is mine' : 'This is not mine'}
          </button>
        </section>
      )}
      {found && (
        <section className="card" style={{ marginTop: 16 }} role="status" aria-labelledby="fT">
          <h2 className="card__title" id="fT">
            Q-Key restored
          </h2>
          <ul className="roles">
            <li className="role">
              <div className="role__who">
                <div>
                  <b className="num">{short(found)}</b>
                  <p>This Q-Key controls this vault.</p>
                </div>
              </div>
              <Link className="btn btn--navy btn--sm" href={vaultHref(found)}>
                Open vault
              </Link>
            </li>
          </ul>
        </section>
      )}
    </>
  );
}
