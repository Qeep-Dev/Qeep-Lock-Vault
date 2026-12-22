'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useConfig } from 'wagmi';
import { decodeEventLog, type Address, type Hex } from 'viem';
import { qVaultFactoryAbi } from '@qeep/abi';
import { LeafJournal, MAX_TIMEKEEPERS, treeFromLeaves } from '@qeep/sdk';
import { exportBackup, generateSeed, importBackup, type QKeyBackupV1 } from '@qeep/sdk/storage';
import { LIVE_NETWORK } from '@/vault/chain';
import { createVaultCall, sendContract, type TxStageEvent } from '@/vault/actions';
import { getQKey, putQKey, qkeyId, updateQKey, type StoredQKey } from '@/vault/qkey-store';
import { adoptUnlocked } from '@/vault/session';
import { readClient } from '@/vault/wagmi';
import type { TreeWorkerOut } from '@/vault/tree.worker';
import { APPROVED } from './copy';
import { DRIPS, NetworkBanners, TxProgress, checkAddress, dripLabel, short, useCanWrite } from './kit';
import { vaultHref } from './LiveHome';
import { WalletBar } from './WalletBar';

const STEPS = ['Q-Key', 'Back up', 'Default Drip', 'Addresses', 'Timekeepers', 'Review'] as const;
export const MIN_PASSPHRASE = 12;

function Stepper({ at }: { at: number }) {
  return (
    <ol className="steps" aria-label="Setup steps">
      {STEPS.map((s, i) => (
        <li key={s} className={i < at ? 'is-done' : i === at ? 'is-now' : ''} aria-current={i === at ? 'step' : undefined}>
          <i>{i + 1}</i>
          {s}
        </li>
      ))}
    </ol>
  );
}

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const backupFileName = (root: Hex) => `qeep-qkey-backup-${root.slice(2, 10)}.json`;

interface Tree {
  root: Hex;
  pubSeed: Hex;
  leaves: Hex[];
}

/** /app/setup (UF-04). Every step keeps its input when the user goes back or the wallet rejects. */
export function Setup() {
  const router = useRouter();
  const params = useSearchParams();
  const config = useConfig();
  const can = useCanWrite();
  const [step, setStep] = useState(0);
  const [stored, setStored] = useState<StoredQKey | null>(null);

  // Step 1
  const seedRef = useRef<Uint8Array | null>(null);
  const [tree, setTree] = useState<Tree | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [genError, setGenError] = useState('');

  // Step 2
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [passErr, setPassErr] = useState('');
  const [backup, setBackup] = useState<QKeyBackupV1 | null>(null);
  const [busy, setBusy] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [confirmErr, setConfirmErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // Steps 3–5
  const [drip, setDrip] = useState<bigint>(DRIPS[1].seconds);
  const [backupAddr, setBackupAddr] = useState('');
  const [cancelAddr, setCancelAddr] = useState('');
  const [addrErr, setAddrErr] = useState<{ backup?: string; cancel?: string }>({});
  const [tks, setTks] = useState<string[]>([]);
  const [tkInput, setTkInput] = useState('');
  const [tkErr, setTkErr] = useState('');

  // Step 6
  const [tx, setTx] = useState<TxStageEvent | null>(null);

  // Resume an interrupted setup (UF-04 failure: "Not deployed").
  useEffect(() => {
    const id = params.get('resume');
    if (!id) return;
    getQKey(id).then(async (k) => {
      if (!k || (k.status !== 'not-deployed' && k.status !== 'deploying')) return;
      setStored(k);
      setTree({ root: k.root, pubSeed: k.pubSeed, leaves: k.leaves });
      if (k.draft) {
        setDrip(BigInt(k.draft.defaultDrip));
        setBackupAddr(k.draft.backup);
        setCancelAddr(k.draft.cancelAddr ?? '');
        setTks(k.draft.timekeepers);
      }
      if (k.status === 'deploying' && k.deployTx) {
        const r = await readClient()
          .getTransactionReceipt({ hash: k.deployTx })
          .catch(() => null);
        if (r?.status === 'success') return finishDeploy(k, r.logs);
      }
      setStep(k.draft ? 5 : 2);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  useEffect(
    () => () => {
      seedRef.current?.fill(0);
    },
    [],
  );

  function generate() {
    setGenError('');
    const seed = generateSeed();
    seedRef.current = seed;
    setProgress({ done: 0, total: 1024 });
    const w = new Worker(new URL('../../vault/tree.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<TreeWorkerOut>) => {
      const m = e.data;
      if (m.type === 'progress') setProgress({ done: m.done, total: m.total });
      if (m.type === 'done') {
        setTree({ root: m.root, pubSeed: m.pubSeed, leaves: m.leaves });
        w.terminate();
      }
      if (m.type === 'error') {
        setGenError(m.message);
        w.terminate();
      }
    };
    w.postMessage({ seed: seed.slice() });
  }

  async function makeBackup(e: React.FormEvent) {
    e.preventDefault();
    if (pass.length < MIN_PASSPHRASE) return setPassErr(`Use at least ${MIN_PASSPHRASE} characters.`);
    if (pass !== pass2) return setPassErr('The two passphrases do not match.');
    if (!tree || !seedRef.current) return;
    setPassErr('');
    setBusy('Encrypting the Q-Key backup…');
    try {
      const b = await exportBackup({ seed: seedRef.current, keyEpoch: 0n, journal: LeafJournal.initial(tree.root, 0n) }, pass);
      setBackup(b);
      download(backupFileName(tree.root), b);
    } finally {
      setBusy('');
    }
  }

  async function confirmBackup(e: React.FormEvent) {
    e.preventDefault();
    const f = fileRef.current?.files?.[0];
    if (!f) return setConfirmErr('Choose the Q-Key backup file you just downloaded.');
    if (!tree || !seedRef.current || !backup) return;
    setConfirmErr('');
    setBusy('Checking the Q-Key backup…');
    try {
      const s = await importBackup(await f.text(), confirmPass);
      const same = s.seed.length === 32 && s.seed.every((b, i) => b === seedRef.current![i]);
      s.seed.fill(0);
      if (!same) return setConfirmErr('This file belongs to a different Q-Key. Choose the file you just downloaded.');
      const id = qkeyId(LIVE_NETWORK!.chain.id, tree.root);
      const rec: StoredQKey = {
        id,
        chainId: LIVE_NETWORK!.chain.id,
        root: tree.root,
        pubSeed: tree.pubSeed,
        leaves: tree.leaves,
        keyEpoch: '0',
        sealed: backup,
        status: 'not-deployed',
        vaults: [],
        backupConfirmedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      await putQKey(rec);
      setStored(rec);
      adoptUnlocked(id, seedRef.current, treeFromLeaves(tree.pubSeed, tree.leaves));
      setConfirmPass('');
      setPass('');
      setPass2('');
      setStep(2);
    } catch (x) {
      setConfirmErr(x instanceof Error && x.name === 'WrongPassphraseError' ? 'The passphrase does not open this file.' : 'This file is not a Q-Key backup.');
    } finally {
      setBusy('');
    }
  }

  function saveAddresses(e: React.FormEvent) {
    e.preventDefault();
    const b = checkAddress(backupAddr);
    const c = cancelAddr.trim() ? checkAddress(cancelAddr) : null;
    const errs: typeof addrErr = {};
    if (!b) errs.backup = 'Enter a backup address: 0x followed by 40 hex characters.';
    if (cancelAddr.trim() && !c) errs.cancel = 'Enter a cancel-only address: 0x followed by 40 hex characters, or leave it empty.';
    if (b && c && b === c) errs.cancel = 'The cancel-only address must differ from the backup address.';
    setAddrErr(errs);
    if (Object.keys(errs).length) return;
    setBackupAddr(b!);
    setCancelAddr(c ?? '');
    setStep(4);
  }

  function addTk(e: React.FormEvent) {
    e.preventDefault();
    const a = checkAddress(tkInput);
    if (!a) return setTkErr('Enter a Timekeeper address: 0x followed by 40 hex characters.');
    if (tks.includes(a)) return setTkErr('This Timekeeper is already on the list.');
    if (tks.length >= MAX_TIMEKEEPERS) return setTkErr('A vault can have up to 3 Timekeepers.');
    setTkErr('');
    setTks([...tks, a]);
    setTkInput('');
  }

  async function toReview() {
    if (!stored) return;
    const draft = { defaultDrip: drip.toString(), backup: backupAddr as Address, cancelAddr: (cancelAddr || null) as Address | null, timekeepers: tks as Address[] };
    setStored(await updateQKey(stored.id, (k) => (k.draft = draft)));
    setStep(5);
  }

  async function finishDeploy(k: StoredQKey, logs: readonly { address: Address; data: Hex; topics: readonly Hex[] }[]) {
    let vault: Address | null = null;
    for (const l of logs) {
      if (l.address.toLowerCase() !== LIVE_NETWORK!.factory.toLowerCase()) continue;
      try {
        const ev = decodeEventLog({ abi: qVaultFactoryAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
        if (ev.eventName === 'VaultCreated') vault = (ev.args as { vault: Address }).vault;
      } catch {
        /* other event */
      }
    }
    if (!vault) throw new Error('The deployment landed, but no VaultCreated event was found.');
    await updateQKey(k.id, (x) => {
      x.status = 'deployed';
      x.vaults = [...new Set([...x.vaults, vault!])];
    });
    router.push(vaultHref(vault));
  }

  async function deploy() {
    if (!stored || !tree) return;
    try {
      const receipt = await sendContract(
        config,
        createVaultCall({ root: tree.root, pubSeed: tree.pubSeed, backup: backupAddr as Address, cancelAddr: (cancelAddr || null) as Address | null, defaultDrip: drip, timekeepers: tks as Address[] }),
        setTx,
        async (hash) => {
          setStored(
            await updateQKey(stored.id, (k) => {
              k.status = 'deploying';
              k.deployTx = hash;
            }),
          );
        },
      );
      await finishDeploy(stored, receipt.logs);
    } catch {
      /* TxProgress shows the reason; input is kept (UF-04) */
    }
  }

  const pct = progress ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <>
      <NetworkBanners />
      <header className="view__head" style={{ marginBottom: 16 }}>
        <h1 id="viewTitle" tabIndex={-1}>
          Create a vault
        </h1>
        <p>Your Q-Key is created on this device and never leaves it unencrypted. The wallet only pays the deployment gas.</p>
      </header>
      <Stepper at={step} />

      {step === 0 && (
        <section className="card" aria-labelledby="s1">
          <h2 className="card__title" id="s1">
            Create your Q-Key
          </h2>
          <p className="card__sub">The Q-Key is 1,024 one-time keys. Each vault action uses one key, and a key is never used twice.</p>
          {!progress && (
            <button className="btn btn--amber" type="button" onClick={generate} data-primary>
              Create Q-Key
            </button>
          )}
          {progress && !tree && (
            <div role="status" aria-live="polite">
              <p>{progress.done < progress.total ? `Deriving 1,024 one-time keys (${pct}%)` : 'Building the Merkle tree'}</p>
              <span className="meter" aria-hidden="true">
                <i style={{ width: `${pct}%` }} />
              </span>
            </div>
          )}
          {genError && <p className="field__error">{genError}</p>}
          {tree && (
            <>
              <p className="note note--ok" role="status">
                <b>Root ready.</b> <span className="num">{short(tree.root)}</span>
              </p>
              <div className="formfoot">
                <button className="btn btn--navy" type="button" onClick={() => setStep(1)} data-primary>
                  Continue to backup
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {step === 1 && tree && (
        <section className="card" aria-labelledby="s2">
          <h2 className="card__title" id="s2">
            Back up your Q-Key
          </h2>
          <p className="note note--warn">
            <b>Without the Q-Key and its backup, funds in this vault cannot be moved.</b> Nobody can recover a lost Q-Key, including QEEP.
          </p>
          {!backup ? (
            <form onSubmit={makeBackup} noValidate>
              <div className="field">
                <label className="field__label" htmlFor="pp1">
                  Passphrase
                </label>
                <input className="input" id="pp1" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
                <p className="field__help">At least {MIN_PASSPHRASE} characters. It encrypts the backup file and the Q-Key on this device.</p>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="pp2">
                  Repeat passphrase
                </label>
                <input className="input" id="pp2" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} />
              </div>
              {passErr && (
                <p className="field__error" role="alert">
                  {passErr}
                </p>
              )}
              <div className="formfoot">
                <button className="btn btn--amber" type="submit" disabled={!!busy}>
                  {busy || 'Download Q-Key backup'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={confirmBackup} noValidate>
              <p className="card__sub">
                The file <span className="num">{backupFileName(tree.root)}</span> was downloaded. Confirm it opens: choose the file and enter the passphrase again.
              </p>
              <div className="field">
                <label className="field__label" htmlFor="bf">
                  Q-Key backup file
                </label>
                <input className="input" id="bf" type="file" accept="application/json,.json" ref={fileRef} />
              </div>
              <div className="field">
                <label className="field__label" htmlFor="pp3">
                  Passphrase
                </label>
                <input className="input" id="pp3" type="password" autoComplete="current-password" value={confirmPass} onChange={(e) => setConfirmPass(e.target.value)} />
              </div>
              {confirmErr && (
                <p className="field__error" role="alert">
                  {confirmErr}
                </p>
              )}
              <div className="formfoot">
                <button className="btn btn--quiet btn--sm" type="button" onClick={() => download(backupFileName(tree.root), backup)}>
                  Download again
                </button>
                <button className="btn btn--navy" type="submit" disabled={!!busy}>
                  {busy || 'Confirm backup'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {step === 2 && (
        <section className="card" aria-labelledby="s3">
          <h2 className="card__title" id="s3">
            Choose a default Drip
          </h2>
          <p className="card__sub">Every withdrawal waits at least this long before anyone can execute it. You can cancel during the Drip.</p>
          <div className="choices" role="radiogroup" aria-labelledby="s3">
            {DRIPS.map((d) => (
              <label key={d.label} className={'choice' + (drip === d.seconds ? ' is-on' : '')}>
                <input type="radio" name="drip" checked={drip === d.seconds} onChange={() => setDrip(d.seconds)} />
                <span className="choice__t">{d.label}</span>
              </label>
            ))}
          </div>
          <div className="formfoot">
            <button className="btn btn--navy" type="button" onClick={() => setStep(3)} data-primary>
              Continue
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <form className="card" onSubmit={saveAddresses} noValidate aria-labelledby="s4">
          <h2 className="card__title" id="s4">
            Set your addresses
          </h2>
          <div className="field">
            <label className="field__label" htmlFor="ba">
              Backup address
            </label>
            <input className="input input--addr" id="ba" spellCheck={false} autoComplete="off" value={backupAddr} onChange={(e) => setBackupAddr(e.target.value)} aria-invalid={addrErr.backup ? true : undefined} />
            {addrErr.backup ? <p className="field__error">{addrErr.backup}</p> : <p className="field__help">Emergency Spill sends everything here, and nowhere else.</p>}
          </div>
          <div className="field">
            <label className="field__label" htmlFor="ca">
              Cancel-only address (optional)
            </label>
            <input className="input input--addr" id="ca" spellCheck={false} autoComplete="off" value={cancelAddr} onChange={(e) => setCancelAddr(e.target.value)} aria-invalid={addrErr.cancel ? true : undefined} />
            {addrErr.cancel ? <p className="field__error">{addrErr.cancel}</p> : <p className="field__help">This wallet can cancel pending withdrawals. It cannot move funds.</p>}
          </div>
          <div className="formfoot">
            <button className="btn btn--quiet btn--sm" type="button" onClick={() => setStep(2)}>
              Back
            </button>
            <button className="btn btn--navy" type="submit">
              Continue
            </button>
          </div>
        </form>
      )}

      {step === 4 && (
        <section className="card" aria-labelledby="s5">
          <h2 className="card__title" id="s5">
            Add Timekeepers (optional)
          </h2>
          <p className="card__sub">A Timekeeper can push a pending withdrawal&apos;s ready time later by up to 8 hours, once. It cannot move funds or cancel.</p>
          {tks.length > 0 && (
            <ul className="roles">
              {tks.map((t) => (
                <li className="role" key={t}>
                  <div className="role__who">
                    <div>
                      <b className="num">{t}</b>
                    </div>
                  </div>
                  <button className="btn btn--quiet btn--sm" type="button" onClick={() => setTks(tks.filter((x) => x !== t))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={addTk} noValidate>
            <div className="field">
              <label className="field__label" htmlFor="tk">
                Timekeeper address
              </label>
              <input className="input input--addr" id="tk" spellCheck={false} autoComplete="off" value={tkInput} onChange={(e) => setTkInput(e.target.value)} />
              {tkErr && <p className="field__error">{tkErr}</p>}
            </div>
            <button className="btn btn--line btn--sm" type="submit" disabled={tks.length >= MAX_TIMEKEEPERS}>
              Add Timekeeper
            </button>
          </form>
          <div className="formfoot">
            <button className="btn btn--quiet btn--sm" type="button" onClick={() => setStep(3)}>
              Back
            </button>
            <button className="btn btn--navy" type="button" onClick={toReview} data-primary>
              Review
            </button>
          </div>
        </section>
      )}

      {step === 5 && tree && (
        <section className="card" aria-labelledby="s6">
          <h2 className="card__title" id="s6">
            Review and create
          </h2>
          <dl className="summary">
            <div>
              <dt>Network</dt>
              <dd>{LIVE_NETWORK?.name}</dd>
            </div>
            <div>
              <dt>Q-Key root</dt>
              <dd className="num">{short(tree.root)}</dd>
            </div>
            <div>
              <dt>Default Drip</dt>
              <dd>{dripLabel(drip)}</dd>
            </div>
            <div>
              <dt>Backup address</dt>
              <dd className="addr">{backupAddr}</dd>
            </div>
            <div>
              <dt>Cancel-only</dt>
              <dd className="addr">{cancelAddr || 'None'}</dd>
            </div>
            <div>
              <dt>Timekeepers</dt>
              <dd>{tks.length ? tks.map((t) => <span key={t} className="addr" style={{ display: 'block' }}>{t}</span>) : 'None'}</dd>
            </div>
          </dl>
          <p className="small" style={{ marginTop: 12 }}>{APPROVED.oneDevice}</p>
          <div style={{ marginTop: 16 }}>
            <WalletBar />
          </div>
          <TxProgress ev={tx} withQKey={false} />
          <div className="formfoot">
            <button className="btn btn--quiet btn--sm" type="button" onClick={() => setStep(4)} disabled={tx?.stage === 'wallet' || tx?.stage === 'submitted'}>
              Back
            </button>
            <button
              className="btn btn--amber"
              type="button"
              onClick={deploy}
              disabled={!can.ok || tx?.stage === 'wallet' || tx?.stage === 'submitted'}
              aria-describedby={can.reason ? 'deployWhy' : undefined}
              data-primary
            >
              {tx?.stage === 'wallet' ? 'Confirm in your wallet…' : tx?.stage === 'submitted' ? 'Deploying…' : 'Create vault'}
            </button>
          </div>
          {can.reason && (
            <p className="field__help" id="deployWhy">
              {can.reason}
            </p>
          )}
        </section>
      )}
    </>
  );
}
