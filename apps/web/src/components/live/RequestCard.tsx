'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAccount, useConfig } from 'wagmi';
import type { Abi, Address } from 'viem';
import { qVaultAbi } from '@qeep/abi';
import { TK_MAX_EXT } from '@qeep/sdk';
import { confirmTx, sendContract, TxFailedError, TxUnconfirmedError, type TxStageEvent } from '@/vault/actions';
import { explainError } from '@/vault/errors';
import type { AssetBalance, LiveRequest, VaultSnapshot } from '@/vault/reads';
import { STARS, useHidden } from './Money';
import { TxProgress, countdown, duration, fmtAmount, short, useCanWrite, when } from './kit';
import { Select } from './Select';

/** Status badges: yellow while it waits, navy when someone can execute it, green when it went through, red when cancelled. */
export const TAG: Record<LiveRequest['state'], { cls: string; label: string }> = {
  pending: { cls: 'tag--pending', label: 'Pending' },
  ready: { cls: 'tag--ready', label: 'Ready to execute' },
  cancelled: { cls: 'tag--cancelled', label: 'Cancelled' },
  executed: { cls: 'tag--executed', label: 'Executed' },
  spilled: { cls: 'tag--cancelled', label: 'Cancelled' },
};

/** Durations a Timekeeper can choose (UF-12). A request can be extended once, so the longest is the default. */
const EXTENSIONS = [3600n, 7200n, 14400n, TK_MAX_EXT];

export const reqLabel = (id: bigint) => `W-${id.toString().padStart(2, '0')}`;

export function assetOf(snap: VaultSnapshot, asset: Address): AssetBalance {
  return snap.balances.find((b) => b.asset.toLowerCase() === asset.toLowerCase()) ?? { asset, symbol: 'TOKEN', decimals: 18, amount: 0n };
}

export function closedNote(r: LiveRequest, snap: VaultSnapshot, hidden = false): string {
  const a = assetOf(snap, r.asset);
  if (r.state === 'executed') return `Executed after the Drip. ${hidden ? STARS : `${fmtAmount(r.amount, a.decimals)} ${a.symbol}`} left the vault.`;
  if (r.state === 'spilled') return 'Closed by Emergency Spill.';
  return 'Cancelled. Nothing left the vault.';
}

/** One ECDSA action button with its own transaction status (execute, cancel-only, Timekeeper). */
export function WalletAction({
  label,
  busyLabel,
  vault,
  functionName,
  args,
  disabled,
  why,
  primary,
  onDone,
}: {
  label: string;
  busyLabel: string;
  vault: Address;
  functionName: string;
  args: unknown[];
  disabled?: boolean;
  why?: string | null;
  primary?: boolean;
  onDone: () => void;
}) {
  const config = useConfig();
  const can = useCanWrite();
  const [ev, setEv] = useState<TxStageEvent | null>(null);
  const running = ev?.stage === 'wallet' || ev?.stage === 'submitted';
  async function run() {
    try {
      if (ev?.stage === 'unconfirmed') await confirmTx(ev.hash, setEv);
      else await sendContract(config, { address: vault, abi: qVaultAbi as Abi, functionName, args }, setEv);
      onDone();
    } catch (e) {
      if (!(e instanceof TxFailedError || e instanceof TxUnconfirmedError)) setEv({ stage: 'failed', message: explainError(e) });
    }
  }
  const reason = disabled ? why : can.reason;
  return (
    <div>
      <button className={'btn btn--sm ' + (primary && !disabled ? 'btn--amber' : 'btn--line')} type="button" onClick={run} disabled={disabled || !can.ok || running} data-primary={primary || undefined}>
        {running ? busyLabel : ev?.stage === 'unconfirmed' ? 'Check again' : label}
      </button>
      {reason && !running && <p className="field__help">{reason}</p>}
      {ev && ev.stage !== 'confirmed' && <TxProgress ev={ev} withQKey={false} />}
    </div>
  );
}

/** Request card with role actions (UF-09..UF-13, AC-30). */
export function RequestCard({
  r,
  snap,
  now,
  full,
  hasQKey,
  onCancelQ,
  onChanged,
  detailHref,
}: {
  r: LiveRequest;
  snap: VaultSnapshot;
  now: bigint;
  full?: boolean;
  hasQKey: boolean;
  onCancelQ: (r: LiveRequest) => void;
  onChanged: () => void;
  detailHref: string;
}) {
  const { address } = useAccount();
  const hidden = useHidden() && !full;
  const [ext, setExt] = useState<bigint>(TK_MAX_EXT);
  const a = assetOf(snap, r.asset);
  // Live state from the ticking chain clock: a pending request turns ready without a reload.
  const state: LiveRequest['state'] = r.state === 'pending' && now >= r.executeAfter ? 'ready' : r.state;
  const open = state === 'pending' || state === 'ready';
  const pend = state === 'pending';
  const tag = r.flagged && pend ? { cls: 'tag--extended', label: 'Extended' } : TAG[state];
  const left = r.executeAfter - now;
  const me = address?.toLowerCase();
  const isCancelAddr = !!me && snap.config.cancelAddr?.toLowerCase() === me;
  const isTk = !!me && snap.config.timekeepers.some((t) => t.toLowerCase() === me);

  return (
    <article className="req req--live" aria-label={`Withdrawal ${reqLabel(r.id)}`} data-testid={`req-${r.id}`}>
      <div className="req__top">
        <div>
          <p className="req__id num">{reqLabel(r.id)}</p>
          <p className="req__amount num">
            {hidden ? STARS : fmtAmount(r.amount, a.decimals)}
            <span>{a.symbol}</span>
          </p>
          <p className="req__dest">
            to <span className={full ? 'addr' : 'num'}>{full ? r.to : short(r.to)}</span>
          </p>
        </div>
        <span className={'tag ' + tag.cls}>{tag.label}</span>
      </div>
      {open && (
        <div className="req__mid">
          <div className="req__time">
            <div>
              <p className="req__cd">
                <span className="cd num">{countdown(pend ? left : 0n)}</span>
              </p>
              <p className="req__cdl">{pend ? `Drip remaining · ready at ${when(r.executeAfter)}` : 'Drip finished. Nothing moves until someone executes.'}</p>
            </div>
          </div>
          {!full && (
            <div className="req__acts">
              {pend ? (
                <button className="btn btn--navy" type="button" onClick={() => onCancelQ(r)} disabled={!hasQKey} data-primary>
                  Cancel with Q-Key
                </button>
              ) : (
                <WalletAction label="Execute withdrawal" busyLabel="Executing…" vault={snap.address} functionName="execute" args={[r.id]} primary onDone={onChanged} />
              )}
              <Link className="btn btn--quiet btn--sm" href={detailHref}>
                All actions
              </Link>
            </div>
          )}
        </div>
      )}
      {state !== 'cancelled' && state !== 'spilled' && (
      <p className="req__facts">
        <span>
          {pend ? 'Ready at' : 'Ready since'} <b className="num">{when(r.executeAfter)}</b>
        </span>
        {r.flagged && <span>Your Timekeeper pushed the ready time later.</span>}
      </p>
      )}
      {!open && <p className="req__perm">{closedNote({ ...r, state }, snap, hidden)}</p>}
      {full && open && (
        <ul className="roles" aria-label={`Who can act on ${reqLabel(r.id)}`}>
          <li className="role">
            <div className="role__who">
              <div>
                <b>You, with your Q-Key</b>
                <p>{pend ? 'Cancel while the Drip is running. Uses one one-time key.' : 'Cancelling was available only while the Drip was running.'}</p>
              </div>
            </div>
            <button className="btn btn--navy btn--sm" type="button" onClick={() => onCancelQ(r)} disabled={!pend || !hasQKey}>
              Cancel with Q-Key
            </button>
          </li>
          <li className="role">
            <div className="role__who">
              <div>
                <b>Cancel-only address</b>
                <p>
                  {snap.config.cancelAddr ? (
                    <>
                      <span className="num">{short(snap.config.cancelAddr)}</span> can cancel a pending request. It cannot move funds.
                    </>
                  ) : (
                    'This vault has no cancel-only address.'
                  )}
                </p>
              </div>
            </div>
            {snap.config.cancelAddr && (
              <WalletAction
                label="Cancel from this address"
                busyLabel="Cancelling…"
                vault={snap.address}
                functionName="cancelByAddress"
                args={[r.id]}
                disabled={!pend || !isCancelAddr}
                why={!pend ? 'The Drip has ended.' : !isCancelAddr ? 'Connect the cancel-only wallet to use this.' : null}
                onDone={onChanged}
              />
            )}
          </li>
          <li className="role">
            <div className="role__who">
              <div>
                <b>Timekeeper</b>
                <p>
                  {!snap.config.timekeepers.length
                    ? 'This vault has no Timekeeper.'
                    : r.flagged
                      ? 'This request has already been extended once.'
                      : `A Timekeeper can add up to ${duration(TK_MAX_EXT)}, once. It cannot move funds or cancel.`}
                </p>
              </div>
            </div>
            {snap.config.timekeepers.length > 0 && (
              <div>
                <label className="field__label" htmlFor={`ext-${r.id}`}>
                  Extend by
                </label>
                <Select id={`ext-${r.id}`} value={ext} onChange={setExt} disabled={!pend || r.flagged || !isTk} options={EXTENSIONS.map((x) => ({ value: x, label: duration(x) }))} />
                <WalletAction
                  label={`Extend delay by ${duration(ext)}`}
                  busyLabel="Extending…"
                  vault={snap.address}
                  functionName="flag"
                  args={[r.id, ext]}
                  disabled={!pend || r.flagged || !isTk}
                  why={!pend ? 'The Drip has ended.' : r.flagged ? null : !isTk ? 'Connect a Timekeeper wallet to use this.' : null}
                  onDone={onChanged}
                />
              </div>
            )}
          </li>
          <li className="role">
            <div className="role__who">
              <div>
                <b>Anyone</b>
                <p>{pend ? 'Available after the Drip ends. Asset, amount, and destination are fixed.' : 'The Drip has ended, so anyone can execute. Asset, amount, and destination are fixed.'}</p>
              </div>
            </div>
            <WalletAction
              label="Execute withdrawal"
              busyLabel="Executing…"
              vault={snap.address}
              functionName="execute"
              args={[r.id]}
              disabled={pend}
              why={pend ? 'This request is not ready to execute yet.' : null}
              primary={!pend}
              onDone={onChanged}
            />
          </li>
        </ul>
      )}
    </article>
  );
}
