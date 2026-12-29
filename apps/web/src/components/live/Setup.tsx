'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useConfig } from 'wagmi';
import { decodeEventLog, zeroAddress, type Address, type Hex } from 'viem';
import { qVaultFactoryAbi } from '@qeep/abi';
import { MAX_TIMEKEEPERS } from '@qeep/sdk';
import { LIVE_NETWORK } from '@/vault/chain';
import { confirmTx, createVaultCall, sendContract, type TxStageEvent } from '@/vault/actions';
import { getQKey, updateQKey, type StoredQKey } from '@/vault/qkey-store';
import { UserError } from '@/vault/errors';
import { nameProblem } from './VaultName';
import { MAX_NAME, cleanName, saveName } from '@/vault/names';
import { ethRoom, readCreationRules } from '@/vault/reads';
import { readClient } from '@/vault/wagmi';
import { APPROVED } from './copy';
import { DRIPS, NetworkBanners, TxProgress, checkAddress, day, dripLabel, fmtAmount, short, useCanWrite } from './kit';
import { vaultHref } from './LiveHome';
import { CreationGate } from './CreationGate';
import { NewQKey } from './NewQKey';

const STEPS = ['Q-Key', 'Back up', 'Default Drip', 'Addresses', 'Timekeepers', 'Review'] as const;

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

/** /app/setup (UF-04). Every step keeps its input when the user goes back or the wallet rejects. */
export function Setup() {
  const router = useRouter();
  const params = useSearchParams();
  const config = useConfig();
  const can = useCanWrite();
  const [step, setStep] = useState(0);
  const [stored, setStored] = useState<StoredQKey | null>(null);

  // Steps 3–5
  const [drip, setDrip] = useState<bigint>(DRIPS[1].seconds);
  const [backupAddr, setBackupAddr] = useState('');
  const [cancelAddr, setCancelAddr] = useState('');
  const [addrErr, setAddrErr] = useState<{ backup?: string; cancel?: string }>({});
  const [tks, setTks] = useState<string[]>([]);
  const [tkInput, setTkInput] = useState('');
  const [tkErr, setTkErr] = useState('');

  // Step 6
  const [name, setName] = useState('');
  const [nameErr, setNameErr] = useState('');
  const [tx, setTx] = useState<TxStageEvent | null>(null);
  const [limit, setLimit] = useState('');
  useEffect(() => {
    if (step !== 5) return;
    readCreationRules()
      .then((r) => setLimit(ethRoom(0n, r.ethCap, r.capUntil, BigInt(Math.floor(Date.now() / 1000))) === null ? 'None' : `${fmtAmount(r.ethCap, 18)} ETH until ${day(r.capUntil)}`))
      .catch(() => setLimit(''));
  }, [step]);

  // Resume an interrupted setup (UF-04 failure: "Not deployed").
  useEffect(() => {
    const id = params.get('resume');
    if (!id) return;
    getQKey(id).then(async (k) => {
      if (!k || k.chainId !== LIVE_NETWORK?.chain.id || (k.status !== 'not-deployed' && k.status !== 'deploying')) return;
      setStored(k);
      if (k.draft) {
        setDrip(BigInt(k.draft.defaultDrip));
        setBackupAddr(k.draft.backup);
        setCancelAddr(k.draft.cancelAddr ?? '');
        setTks(k.draft.timekeepers);
        setName(k.draft.name ?? '');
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

  function saveAddresses(e: React.FormEvent) {
    e.preventDefault();
    const b = checkAddress(backupAddr);
    const c = cancelAddr.trim() ? checkAddress(cancelAddr) : null;
    const errs: typeof addrErr = {};
    if (!b || b === zeroAddress) errs.backup = 'Enter a backup address: 0x followed by 40 hex characters.';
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
    const draft = { defaultDrip: drip.toString(), backup: backupAddr as Address, cancelAddr: (cancelAddr || null) as Address | null, timekeepers: tks as Address[], name: cleanName(name) };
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
    if (!vault) throw new UserError('The transaction went through, but no new vault was found in it.');
    const saved = await updateQKey(k.id, (x) => {
      x.status = 'deployed';
      x.vaults = [...new Set([...x.vaults, vault!])];
    });
    if (saved.draft?.name) saveName(vault, saved.draft.name);
    router.push(vaultHref(vault));
  }

  async function deploy() {
    if (!stored) return;
    const taken = nameProblem(name);
    setNameErr(taken);
    if (taken) return document.getElementById('newVaultName')?.focus();
    try {
      if (tx?.stage === 'unconfirmed') return await finishDeploy(stored, (await confirmTx(tx.hash, setTx)).logs);
      const receipt = await sendContract(
        config,
        createVaultCall({ root: stored.root, pubSeed: stored.pubSeed, backup: backupAddr as Address, cancelAddr: (cancelAddr || null) as Address | null, defaultDrip: drip, timekeepers: tks as Address[] }),
        setTx,
        async (hash) => {
          setStored(
            await updateQKey(stored.id, (k) => {
              k.status = 'deploying';
              k.deployTx = hash;
              if (k.draft) k.draft.name = cleanName(name);
            }),
          );
        },
      );
      await finishDeploy(stored, receipt.logs);
    } catch {
      /* TxProgress shows the reason; input is kept (UF-04) */
    }
  }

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

      {step < 2 && (
        <CreationGate>
          <NewQKey
            keyEpoch={0n}
            status="not-deployed"
            vaults={[]}
            onPhase={setStep}
            onReady={(k) => {
              setStored(k);
              setStep(2);
            }}
          />
        </CreationGate>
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

      {step === 5 && stored && (
        <section className="card" aria-labelledby="s6">
          <h2 className="card__title" id="s6">
            Review and create
          </h2>
          <div className="field">
            <label className="field__label" htmlFor="newVaultName">
              Vault name (optional)
            </label>
            <input className="input" id="newVaultName" maxLength={MAX_NAME} autoComplete="off" placeholder="For example, Savings" value={name} onChange={(e) => (setNameErr(''), setName(e.target.value))} disabled={tx?.stage === 'wallet' || tx?.stage === 'submitted'} aria-invalid={nameErr ? true : undefined} aria-describedby={nameErr ? 'newVaultNameE' : 'newVaultNameH'} />
            <p className="field__help" id="newVaultNameH">
              A label on this device only. It is not stored on the chain, and you can change it later.
            </p>
            {nameErr && (
              <p className="field__error" id="newVaultNameE" role="alert">
                {nameErr}
              </p>
            )}
          </div>
          <dl className="summary">
            <div>
              <dt>Network</dt>
              <dd>{LIVE_NETWORK?.name}</dd>
            </div>
            <div>
              <dt>Q-Key root</dt>
              <dd className="num">{short(stored.root)}</dd>
            </div>
            <div>
              <dt>Default Drip</dt>
              <dd>{dripLabel(drip)}</dd>
            </div>
            {limit && (
              <div>
                <dt>ETH limit</dt>
                <dd>{limit}</dd>
              </div>
            )}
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
          <TxProgress ev={tx} withQKey={false} />
          <div className="formfoot">
            <button className="btn btn--quiet btn--sm" type="button" onClick={() => setStep(4)} disabled={tx?.stage === 'wallet' || tx?.stage === 'submitted' || tx?.stage === 'unconfirmed'}>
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
              {tx?.stage === 'wallet' ? 'Confirm in your wallet…' : tx?.stage === 'submitted' ? 'Deploying…' : tx?.stage === 'unconfirmed' ? 'Check again' : 'Create vault'}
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
