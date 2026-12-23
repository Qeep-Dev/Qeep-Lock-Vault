'use client';

import { useEffect, useRef, useState } from 'react';
import { useConfig } from 'wagmi';
import type { Address, TransactionReceipt } from 'viem';
import { LEAVES } from '@qeep/sdk';
import { authorizeQAction, prepareQAction, TxFailedError, TxUnconfirmedError, type PreparedQAction, type QIntent, type TxStageEvent } from '@/vault/actions';
import { LIVE_NETWORK } from '@/vault/chain';
import { explainError, isNetworkError } from '@/vault/errors';
import type { StoredQKey } from '@/vault/qkey-store';
import { unlockQKey, UnlockError, useUnlocked } from '@/vault/session';
import { TxProgress, useCanWrite } from './kit';
import { PassphraseInput } from './PassphraseInput';

export interface AuthorizeRequest {
  intent: QIntent;
  title: string;
  lede?: string;
  rows: { k: string; v: React.ReactNode }[];
  note?: string;
  danger?: boolean;
  confirmLabel?: string;
  label: string;
}

/** Passphrase panel shown where the dialog would show the one-time key (XS-05, UF-05). */
export function UnlockPanel({ qk, onUnlocked }: { qk: StoredQKey; onUnlocked?: () => void }) {
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await unlockQKey(qk, pass);
      setPass('');
      onUnlocked?.();
    } catch (x) {
      setErr(x instanceof UnlockError ? `${x.message}${x.retryInMs >= 2000 ? ` Wait ${Math.ceil(x.retryInMs / 1000)} seconds before the next try.` : ''}` : explainError(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} noValidate className="dlg__key" style={{ display: 'block' }} data-testid="unlock-panel">
      <label className="field__label" htmlFor="unlockPass">
        Unlock Q-Key
      </label>
      <p style={{ margin: '0 0 8px' }}>Enter the passphrase of this Q-Key. It stays unlocked in this tab for 15 minutes of inactivity.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <PassphraseInput id="unlockPass" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
        <button className="btn btn--navy btn--sm" type="submit" disabled={busy || !pass}>
          {busy ? 'Unlocking…' : 'Unlock Q-Key'}
        </button>
      </div>
      {err && (
        <p className="field__error" role="alert" style={{ marginTop: 8 }}>
          {err}
        </p>
      )}
    </form>
  );
}

/** "Authorize this …" dialog (UF-08, UF-10, UF-14, UF-17). Reads the chain again right before signing (DR-04). */
export function AuthorizeDialog({
  req,
  qk,
  vault,
  onClose,
  onDone,
}: {
  req: AuthorizeRequest | null;
  qk: StoredQKey | null;
  vault: Address;
  onClose: () => void;
  onDone: (receipt: TransactionReceipt, leafIndex: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const config = useConfig();
  const can = useCanWrite();
  const unlocked = useUnlocked(qk?.id);
  const [prepared, setPrepared] = useState<PreparedQAction | null>(null);
  const [prepErr, setPrepErr] = useState('');
  const [ev, setEv] = useState<TxStageEvent | null>(null);
  const signedRef = useRef<PreparedQAction | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (req && !d.open) d.showModal();
    if (!req && d.open) d.close();
  }, [req]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset per request
    setPrepared(null);
    setPrepErr('');
    setEv(null);
    if (!req || !qk) return;
    let live = true;
    prepareQAction(qk, vault, req.intent)
      .then((p) => live && setPrepared(p))
      .catch((e) => live && setPrepErr(explainError(e)));
    return () => {
      live = false;
    };
  }, [req, qk, vault]);

  const running = ev?.stage === 'qkey-signing' || ev?.stage === 'wallet' || ev?.stage === 'submitted';

  async function go() {
    if (!req || !qk || !prepared) return;
    try {
      // "Send again" after a rejection that never reached the chain resends the identical signed payload
      // (XS-02): signAction returns the stored signature for the same digest. Otherwise the chain context is read
      // again right before signing, because the dialog may have been open for a while (DR-04).
      const retrySame = signedRef.current === prepared && ev?.stage === 'failed' && !ev.hash;
      let target = prepared;
      if (!retrySame) {
        target = await prepareQAction(qk, vault, req.intent);
        setPrepared(target);
      }
      signedRef.current = target;
      let out;
      try {
        out = await authorizeQAction(config, qk, vault, target, req.label, setEv);
      } catch (e) {
        if (!retrySame || e instanceof TxFailedError || e instanceof TxUnconfirmedError || isNetworkError(e)) throw e;
        // The chain moved on (nonce or epoch changed, or the signature expired): sign a new message with a new leaf.
        target = await prepareQAction(qk, vault, req.intent);
        setPrepared(target);
        signedRef.current = target;
        out = await authorizeQAction(config, qk, vault, target, req.label, setEv);
      }
      onDone(out.receipt, out.leafIndex);
    } catch (e) {
      if (!(e instanceof TxFailedError || e instanceof TxUnconfirmedError)) setEv({ stage: 'failed', message: explainError(e) });
    }
  }

  return (
    <dialog className={'dlg' + (req?.danger ? ' dlg--danger' : '')} ref={ref} aria-labelledby="authTitle" onCancel={(e) => (running ? e.preventDefault() : onClose())}>
      {req && (
        <div className="dlg__in">
          <div className="dlg__head">
            <h2 id="authTitle" tabIndex={-1}>
              {req.title}
            </h2>
          </div>
          {req.lede && <p className="dlg__lede">{req.lede}</p>}
          <dl className="summary">
            {req.rows.map((r) => (
              <div key={r.k}>
                <dt>{r.k}</dt>
                <dd>{r.v}</dd>
              </div>
            ))}
            <div>
              <dt>Vault</dt>
              <dd className="addr">{vault}</dd>
            </div>
            <div>
              <dt>Chain</dt>
              <dd>
                {LIVE_NETWORK?.name} ({LIVE_NETWORK?.chain.id})
              </dd>
            </div>
            {prepared && (
              <div>
                <dt>Nonce</dt>
                <dd className="num">{prepared.action.nonce.toString()}</dd>
              </div>
            )}
          </dl>
          {req.note && <p className="small" style={{ marginTop: 12 }}>{req.note}</p>}
          {!qk && (
            <p className="dlg__key" role="alert">
              This device has no Q-Key for this vault. <a href="/app/restore">Restore from backup.</a>
            </p>
          )}
          {qk && !unlocked && <UnlockPanel qk={qk} />}
          {qk && unlocked && prepared && (
            <p className="dlg__key">
              {prepared.nextLeaf === null ? (
                <b>No one-time keys are left. Rotate the Q-Key root first.</b>
              ) : (
                <span>
                  One-time key <b className="num">{prepared.nextLeaf + 1}</b> of {LEAVES.toLocaleString('en-US')}.
                </span>
              )}
            </p>
          )}
          {prepErr && (
            <p className="field__error" role="alert" style={{ marginTop: 12 }}>
              {prepErr}
            </p>
          )}
          <TxProgress ev={ev} />
          {!can.ok && (
            <p className="field__help" style={{ marginTop: 10 }}>
              {can.reason}
            </p>
          )}
          <div className="dlg__foot">
            <button className="btn btn--quiet" type="button" onClick={onClose} disabled={running} autoFocus={req.danger}>
              {ev?.stage === 'confirmed' || ev?.stage === 'unconfirmed' ? 'Close' : req.danger ? 'Keep assets in vault' : 'Cancel'}
            </button>
            {/* A sent action waits in "Waiting for confirmation", which looks for its receipt before sending again. */}
            {ev?.stage !== 'confirmed' && ev?.stage !== 'unconfirmed' && (
              <button
                className={'btn ' + (req.danger ? 'btn--danger' : 'btn--navy')}
                type="button"
                onClick={go}
                disabled={!qk || !unlocked || !prepared || prepared.nextLeaf === null || running || !can.ok}
                data-primary
              >
                {ev?.stage === 'qkey-signing'
                  ? 'Signing with Q-Key…'
                  : ev?.stage === 'wallet'
                    ? 'Confirm in your wallet…'
                    : ev?.stage === 'submitted'
                      ? 'Waiting for the chain…'
                      : ev?.stage === 'failed'
                        ? 'Send again'
                        : req.confirmLabel ?? 'Authorize with Q-Key'}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
