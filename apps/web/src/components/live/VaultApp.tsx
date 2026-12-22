'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useConfig } from 'wagmi';
import { zeroAddress, type Address, type Hex } from 'viem';
import { ChangeKind, FIRST_RESERVED_LEAF, LEAVES, LOW_KEYS_WARNING, MAX_ASSETS, MAX_DELAY, MAX_TIMEKEEPERS, encodeChangeData } from '@qeep/sdk';
import { discardOutbox, sendEth, sendOutbox, TxFailedError, type QIntent, type TxStageEvent } from '@/vault/actions';
import { LIVE_NETWORK, explorerAddress, explorerTx } from '@/vault/chain';
import { listOutbox, qkeysForVault, updateQKey, type OutboxItem, type StoredQKey } from '@/vault/qkey-store';
import { fetchActivity, tokenMeta, type ApiActivity, type LiveRequest, type VaultSnapshot } from '@/vault/reads';
import { lockQKey, useUnlocked } from '@/vault/session';
import { AuthorizeDialog, UnlockPanel, type AuthorizeRequest } from './AuthorizeDialog';
import { NetworkBanners, RpcError, TxProgress, checkAddress, countdown, dripLabel, duration, fmtAmount, parseAmount, short, useCanWrite, useChainNow, useVault, when } from './kit';
import { RequestCard, WalletAction, assetOf, reqLabel } from './RequestCard';
import { Rotate } from './Rotate';
import { SpillSuggestions, addAssetRequest } from './SpillSuggestions';
import { TokenLogo } from './TokenLogo';
import { Notifications } from './Notifications';
import { backupFileName } from './NewQKey';

export type VaultView = 'overview' | 'deposit' | 'withdrawals' | 'security';
const CHANGE_LABEL: Record<string, string> = {
  BACKUP: 'Backup address',
  ROOT: 'Q-Key root',
  TK_ADD: 'Add Timekeeper',
  TK_REMOVE: 'Remove Timekeeper',
  CANCEL_ADDR: 'Cancel-only address',
  ASSET_REMOVE: 'Remove asset from Spill',
};

export function VaultApp({ address, view, requestId }: { address: Address; view: VaultView; requestId: bigint | null }) {
  const { snap, status, error, loading, reload } = useVault(address);
  const now = useChainNow(snap?.timestamp);
  const [keys, setKeys] = useState<StoredQKey[]>([]);
  // The Q-Key whose root is active on the chain; after a rotation applies this switches to the new one (UF-16).
  const active = snap ? keys.find((k) => k.root.toLowerCase() === snap.config.root.toLowerCase()) : undefined;
  const qk = active ?? keys[0] ?? null;
  const [auth, setAuth] = useState<AuthorizeRequest | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const unlocked = useUnlocked(qk?.id);

  const refreshLocal = useCallback(async () => {
    if (!LIVE_NETWORK) return;
    setKeys(await qkeysForVault(LIVE_NETWORK.chain.id, address).catch(() => []));
    setOutbox((await listOutbox().catch(() => [])).filter((o) => o.vault.toLowerCase() === address.toLowerCase()));
  }, [address]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the local Q-Key and outbox
    void refreshLocal();
  }, [refreshLocal]);

  // After a rotation applied: mark the new Q-Key as current and archive the replaced one.
  useEffect(() => {
    if (!active) return;
    const replaced = active.status === 'deployed' ? [] : keys.filter((k) => k.id !== active.id && k.status === 'deployed' && k.vaults.length === 1);
    if (active.status === 'deployed') return;
    void (async () => {
      await updateQKey(active.id, (k) => (k.status = 'deployed'));
      for (const r of replaced) await updateQKey(r.id, (k) => (k.status = 'archived'));
      await refreshLocal();
    })().catch(() => undefined);
  }, [active, keys, refreshLocal]);

  // The device's Q-Key matches the vault's active root; otherwise Q-Key actions are disabled (stale backup).
  const qkActive = !!active;
  const base = `/app/v/${LIVE_NETWORK?.chain.id}/${address.toLowerCase()}`;

  const ask = (r: AuthorizeRequest) => setAuth(r);
  const done = (msg: string) => {
    setToast(msg);
    void reload();
    void refreshLocal();
  };

  if (!snap) {
    return (
      <>
        <NetworkBanners status={status} />
        <Head address={address} qk={qk} />
        {loading && <p role="status">Reading the vault from the chain…</p>}
        {error && <RpcError message={error} onRetry={() => void reload()} />}
      </>
    );
  }

  const cancelQ = (r: LiveRequest) => {
    const a = assetOf(snap, r.asset);
    ask({
      intent: { type: 'cancel', requestId: r.id },
      title: `Cancel ${reqLabel(r.id)}?`,
      lede: `${fmtAmount(r.amount, a.decimals)} ${a.symbol} stays in the vault.`,
      rows: [
        { k: 'Action', v: 'Cancel withdrawal' },
        { k: 'Request', v: reqLabel(r.id) },
      ],
      label: `Cancel ${reqLabel(r.id)}`,
      confirmLabel: 'Cancel with Q-Key',
    });
  };

  const req = requestId !== null ? snap.requests.find((r) => r.id === requestId) ?? null : null;

  return (
    <>
      <NetworkBanners status={status} snap={snap} />
      <Head address={address} qk={qk} />

      {toast && (
        <div className="banner" role="status" data-testid="toast">
          <p>{toast}</p>
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => setToast(null)}>
            Dismiss
          </button>
        </div>
      )}

      <QKeyStatus qk={qk} active={qkActive} unlocked={!!unlocked} snap={snap} base={base} />
      <Outbox items={outbox} qk={qk} onChanged={() => done('Transaction confirmed.')} onDiscarded={refreshLocal} now={now} />

      {view === 'overview' && <Overview snap={snap} now={now} ask={ask} qkActive={qkActive} onCancelQ={cancelQ} onChanged={() => void reload()} base={base} safeBlock={status?.safeBlock ?? null} />}
      {view === 'deposit' && <Deposit snap={snap} onChanged={() => void reload()} />}
      {view === 'withdrawals' &&
        (requestId !== null ? (
          req ? (
            <section aria-label="Request detail">
              <p className="small">
                <Link href={`${base}/withdrawals`}>All withdrawals</Link>
              </p>
              <RequestCard r={req} snap={snap} now={now} full hasQKey={qkActive} onCancelQ={cancelQ} onChanged={() => void reload()} detailHref="#" />
            </section>
          ) : (
            <div className="empty">
              <h3>This request is not on the chain.</h3>
              <p>Check the link. Requests are numbered from W-01 in each vault.</p>
            </div>
          )
        ) : (
          <Withdrawals snap={snap} now={now} qkActive={qkActive} onCancelQ={cancelQ} onChanged={() => void reload()} base={base} ask={ask} />
        ))}
      {view === 'security' && <Security snap={snap} now={now} keys={keys} onPrepared={() => void refreshLocal()} qk={qk} qkActive={qkActive} ask={ask} onChanged={() => void reload()} />}

      <AuthorizeDialog
        req={auth}
        qk={qkActive ? qk : null}
        vault={address}
        onClose={() => setAuth(null)}
        onDone={(receipt, leaf) => {
          const label = auth?.label ?? 'Action';
          setAuth(null);
          done(`${label}: confirmed in block ${receipt.blockNumber}. One-time key ${leaf + 1} used.`);
        }}
      />
    </>
  );
}

function Head({ address, qk }: { address: Address; qk: StoredQKey | null }) {
  const link = explorerAddress(address);
  return (
    <header className="view__head" style={{ marginBottom: 16 }}>
      <h1 id="viewTitle" tabIndex={-1}>
        Vault <span className="num">{short(address)}</span>
      </h1>
      <p>
        <span className="addr">{address}</span>
        {link && (
          <>
            {' · '}
            <a href={link} target="_blank" rel="noreferrer">
              Explorer
            </a>
          </>
        )}
        {qk ? '' : ' · Opened by address (no Q-Key on this device)'}
      </p>
    </header>
  );
}

function QKeyStatus({ qk, active, unlocked, snap, base }: { qk: StoredQKey | null; active: boolean; unlocked: boolean; snap: VaultSnapshot; base: string }) {
  if (!qk) return null;
  if (!active)
    return (
      <p className="note note--warn" role="status" style={{ marginBottom: 16 }}>
        <b>The Q-Key on this device is not this vault&apos;s active key.</b> The root may have been rotated. <a href="/app/restore">Restore the current Q-Key backup.</a>
      </p>
    );
  const low = snap.keysLeft <= LOW_KEYS_WARNING;
  return (
    <div style={{ marginBottom: 16 }}>
      {low && (
        <p className="note note--warn" role="status">
          <b>{snap.keysLeft} one-time keys left.</b>{' '}
          {snap.pending.some((p) => p.name === 'ROOT') ? 'A new Q-Key root is queued.' : <Link href={`${base}/security#rotate`}>Rotate your Q-Key root.</Link>}
        </p>
      )}
      {unlocked ? (
        <p className="small">
          Q-Key unlocked in this tab. It locks after 15 minutes of inactivity.{' '}
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => lockQKey(qk.id)}>
            Lock now
          </button>
        </p>
      ) : (
        <UnlockPanel qk={qk} />
      )}
    </div>
  );
}

function Outbox({ items, qk, onChanged, onDiscarded, now }: { items: OutboxItem[]; qk: StoredQKey | null; onChanged: () => void; onDiscarded: () => void; now: bigint }) {
  const config = useConfig();
  const can = useCanWrite();
  const [ev, setEv] = useState<Record<string, TxStageEvent | null>>({});
  if (!items.length || !qk) return null;
  return (
    <section className="card" style={{ marginBottom: 16 }} aria-labelledby="obT" data-testid="outbox">
      <h2 className="card__title" id="obT">
        Waiting for confirmation
      </h2>
      <p className="card__sub">These actions were signed with your Q-Key but have not landed yet. Sending again reuses the same signature and the same one-time key.</p>
      <ul className="roles">
        {items.map((o) => {
          const expired = BigInt(o.validUntil) <= now;
          return (
            <li className="role" key={o.digest}>
              <div className="role__who">
                <div>
                  <b>{o.label}</b>
                  <p>
                    One-time key {o.leafIndex + 1} · {expired ? 'signature expired' : `valid until ${when(BigInt(o.validUntil))}`}
                    {o.txHash && explorerTx(o.txHash) && (
                      <>
                        {' · '}
                        <a href={explorerTx(o.txHash)!} target="_blank" rel="noreferrer">
                          last transaction
                        </a>
                      </>
                    )}
                  </p>
                  <TxProgress ev={ev[o.digest] ?? null} />
                </div>
              </div>
              {expired ? (
                <button
                  className="btn btn--quiet btn--sm"
                  type="button"
                  onClick={async () => {
                    await discardOutbox(qk, o);
                    onDiscarded();
                  }}
                >
                  Discard
                </button>
              ) : (
                <button
                  className="btn btn--line btn--sm"
                  type="button"
                  disabled={!can.ok}
                  onClick={async () => {
                    try {
                      await sendOutbox(config, qk, o, (e) => setEv((m) => ({ ...m, [o.digest]: e })));
                      onChanged();
                    } catch (e) {
                      if (e instanceof TxFailedError && e.hash) onDiscarded();
                    }
                  }}
                >
                  Send again
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function activityText(a: ApiActivity, snap: VaultSnapshot): string {
  const args = a.args as Record<string, string>;
  const amt = (asset: string | undefined, v: string | undefined) => {
    const m = assetOf(snap, (asset as Address) ?? zeroAddress);
    return v ? `${fmtAmount(BigInt(v), m.decimals)} ${m.symbol}` : '';
  };
  switch (a.event) {
    case 'EthReceived':
      return `Deposited ${amt(zeroAddress, args.amount)}`;
    case 'Transfer': {
      // Any token contract can send here; only tokens in the asset list are shown with an amount and symbol.
      const known = snap.balances.some((b) => b.asset.toLowerCase() === a.contract.toLowerCase());
      return known ? `Deposited ${amt(a.contract, args.value)}` : `Unlisted token received (${short(a.contract)})`;
    }
    case 'WithdrawRequested':
      return `${reqLabel(BigInt(args.requestId))} requested: ${amt(args.asset, args.amount)}`;
    case 'WithdrawCancelled':
      return `${reqLabel(BigInt(args.requestId))} cancelled`;
    case 'WithdrawFlagged':
      return `${reqLabel(BigInt(args.requestId))} extended by a Timekeeper`;
    case 'WithdrawExecuted':
      return `${reqLabel(BigInt(args.requestId))} executed`;
    case 'Spilled':
      return 'Emergency Spill to the backup address';
    case 'SpillAsset':
      return `Spill ${args.ok === 'true' || (args.ok as unknown) === true ? 'sent' : 'could not send'} ${amt(args.asset, args.amount)}`;
    case 'ChangeQueued':
      return `Change queued: ${CHANGE_LABEL[['BACKUP', 'ROOT', 'TK_ADD', 'TK_REMOVE', 'CANCEL_ADDR', 'ASSET_REMOVE'][Number(args.kind)]] ?? 'configuration'}`;
    case 'ChangeCancelled':
      return 'Change cancelled';
    case 'ChangeApplied':
      return 'Change applied';
    case 'AssetAdded':
      return 'Asset added to Spill';
    case 'LeafUsed':
      return `One-time key ${Number(args.leafIndex) + 1} used`;
    case 'VaultCreated':
      return 'Vault created';
    default:
      return a.event;
  }
}

function Activity({ snap, safeBlock }: { snap: VaultSnapshot; safeBlock: number | null }) {
  const [items, setItems] = useState<ApiActivity[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchActivity(snap.address, 20).then((x) => live && setItems(x));
    return () => {
      live = false;
    };
  }, [snap.address, snap.blockNumber]);
  if (items === undefined) return <p className="muted">Loading activity…</p>;
  if (items === null) return <p className="muted">Activity is not available yet. The indexer may still be catching up; balances and requests above come from the chain.</p>;
  const list = items.filter((a) => a.event !== 'LeafUsed');
  if (!list.length) return <p className="muted">No activity yet.</p>;
  return (
    <div className="card">
      {list.map((a) => {
        const link = explorerTx(a.txHash);
        return (
          <div className="act" key={`${a.txHash}:${a.logIndex}`}>
            <div className="act__x">
              <b>{activityText(a, snap)}</b>
              <span>
                Block <span className="num">{a.blockNumber}</span>
                {/* DR-27: events above the safe block are included by the sequencer but not yet posted to L1. */}
                {safeBlock !== null && a.blockNumber > safeBlock && <> · unconfirmed</>}
                {link && (
                  <>
                    {' · '}
                    <a href={link} target="_blank" rel="noreferrer">
                      transaction
                    </a>
                  </>
                )}
              </span>
            </div>
            <span className="act__t num">{new Date(a.blockTime).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        );
      })}
    </div>
  );
}

function Assets({ snap }: { snap: VaultSnapshot }) {
  const open = (asset: Address) =>
    snap.requests.filter((r) => (r.state === 'pending' || r.state === 'ready') && r.asset.toLowerCase() === asset.toLowerCase()).reduce((s, r) => s + r.amount, 0n);
  return (
    <div className="card">
      {snap.balances.map((b) => {
        const p = open(b.asset);
        return (
          <div className="asset" key={b.asset}>
            <TokenLogo asset={b.asset} symbol={b.symbol} />
            <div className="asset__name">
              <b>{b.symbol}</b>
              <span>{b.asset === zeroAddress ? 'Native' : <span className="num">{short(b.asset)}</span>}</span>
            </div>
            <div className="asset__bal">
              <b className="num">
                {fmtAmount(b.amount, b.decimals)} {b.symbol}
              </b>
              {p > 0n && <span className="num">{fmtAmount(p, b.decimals)} in open withdrawals</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Overview({ snap, now, ask, qkActive, onCancelQ, onChanged, base, safeBlock }: { snap: VaultSnapshot; now: bigint; ask: (r: AuthorizeRequest) => void; qkActive: boolean; onCancelQ: (r: LiveRequest) => void; onChanged: () => void; base: string; safeBlock: number | null }) {
  const live = snap.requests.filter((r) => r.state === 'pending' || r.state === 'ready').sort((a, b) => Number(a.executeAfter - b.executeAfter));
  const ready = live.filter((r) => now >= r.executeAfter).length;
  const waiting = live.length - ready;
  const line = !live.length
    ? 'Locked. Nothing is waiting to leave.'
    : [waiting ? (waiting > 1 ? `${waiting} withdrawals are waiting out their Drip.` : 'One withdrawal is waiting out its Drip.') : '', ready ? (ready > 1 ? `${ready} are ready to execute.` : 'One withdrawal is ready to execute.') : '']
        .filter(Boolean)
        .join(' ');
  const pct = Math.max(0, Math.min(100, (snap.keysLeft / LEAVES) * 100));
  return (
    <>
      <section className="vsum" aria-label="Vault summary">
        <div>
          <p className="vsum__k">
            {LIVE_NETWORK?.name} · <span className="num">{short(snap.address)}</span>
          </p>
          <p className="vsum__state">{line}</p>
          <div className="vsum__acts">
            <Link className="btn btn--amber btn--sm" href={`${base}/withdrawals`} data-primary>
              Request withdrawal
            </Link>
            <Link className="btn btn--line btn--sm" href={`${base}/deposit`}>
              Deposit
            </Link>
          </div>
        </div>
        <dl className="vsum__facts">
          <div>
            <dt>Q-Key</dt>
            <dd>
              <span className="num">
                {snap.keysLeft.toLocaleString('en-US')} of {LEAVES.toLocaleString('en-US')}
              </span>{' '}
              keys left
              <span className="meter" aria-hidden="true">
                <i style={{ width: `${pct.toFixed(1)}%` }} />
              </span>
            </dd>
          </div>
          <div>
            <dt>Default Drip</dt>
            <dd>{dripLabel(snap.config.defaultDrip)}</dd>
          </div>
          <div>
            <dt>Timekeepers</dt>
            <dd>{snap.config.timekeepers.length ? `${snap.config.timekeepers.length} active` : 'None'}</dd>
          </div>
          <div>
            <dt>Backup address</dt>
            <dd className="num">{short(snap.config.backup)}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="ovW">
        <h2 className="h-sec" id="ovW">
          {live.length > 1 ? 'Withdrawals waiting' : live.length ? 'Withdrawal waiting' : 'Withdrawals'}
        </h2>
        {live.length ? (
          live.map((r) => <RequestCard key={String(r.id)} r={r} snap={snap} now={now} hasQKey={qkActive} onCancelQ={onCancelQ} onChanged={onChanged} detailHref={`${base}/withdrawals/${r.id}`} />)
        ) : (
          <div className="empty">
            <h3>No withdrawal waiting</h3>
            <p>Every asset is resting in the vault. A request starts a Drip, and you can cancel it at any point before the Drip ends.</p>
          </div>
        )}
      </section>
      <section aria-labelledby="ovA">
        <h2 className="h-sec" id="ovA">
          Assets
        </h2>
        <Assets snap={snap} />
        <SpillSuggestions snap={snap} qkActive={qkActive} ask={ask} />
      </section>
      <section aria-labelledby="ovL">
        <h2 className="h-sec" id="ovL">
          Recent activity
        </h2>
        <Activity snap={snap} safeBlock={safeBlock} />
      </section>
    </>
  );
}

function Deposit({ snap, onChanged }: { snap: VaultSnapshot; onChanged: () => void }) {
  const config = useConfig();
  const can = useCanWrite();
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState('');
  const [ev, setEv] = useState<TxStageEvent | null>(null);
  useEffect(() => {
    import('qrcode').then((q) => q.toString(snap.address, { type: 'svg', margin: 1 }).then(setQr));
  }, [snap.address]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(snap.address);
      setCopied('Address copied');
    } catch {
      const el = document.getElementById('vaultAddr');
      if (el) window.getSelection()?.selectAllChildren(el);
      setCopied('Address selected');
    }
  }
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const v = parseAmount(amount, 18);
    if (!v || v <= 0n) return setErr('Enter an amount greater than zero.');
    setErr('');
    try {
      await sendEth(config, snap.address, v, setEv);
      setAmount('');
      onChanged();
    } catch {
      /* shown by TxProgress */
    }
  }
  return (
    <>
      <section className="card" aria-labelledby="dT">
        <h2 className="card__title" id="dT">
          Vault address
        </h2>
        <p className="card__sub">Send assets to this address like any other transfer. Depositing needs no Q-Key.</p>
        <p className="note">
          <b>Send only on {LIVE_NETWORK?.name}.</b> This is a testnet: use test funds only.
        </p>
        <div className="depqr">
          <span className="depqr__code" aria-label="QR code of the vault address" role="img" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="addr" id="vaultAddr">
            {snap.address}
          </p>
          <button className="btn btn--line btn--sm" type="button" onClick={copy}>
            Copy address
          </button>
          <span role="status" className="small depqr__ok">
            {copied}
          </span>
        </div>
      </section>
      <form className="card" style={{ marginTop: 16 }} onSubmit={send} noValidate aria-labelledby="deT">
        <h2 className="card__title" id="deT">
          Send ETH from the connected wallet
        </h2>
        <div className="field">
          <label className="field__label" htmlFor="depAmt">
            Amount (ETH)
          </label>
          <input className="input" id="depAmt" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
          {err && <p className="field__error">{err}</p>}
        </div>
        <TxProgress ev={ev} withQKey={false} />
        <div className="formfoot">
          <button className="btn btn--navy btn--sm" type="submit" disabled={!can.ok || ev?.stage === 'wallet' || ev?.stage === 'submitted'}>
            Deposit ETH
          </button>
        </div>
        {can.reason && <p className="field__help">{can.reason}</p>}
      </form>
      <section aria-labelledby="dbT">
        <h2 className="h-sec" id="dbT">
          Vault balances
        </h2>
        <Assets snap={snap} />
      </section>
    </>
  );
}

function Withdrawals({
  snap,
  now,
  qkActive,
  onCancelQ,
  onChanged,
  base,
  ask,
}: {
  snap: VaultSnapshot;
  now: bigint;
  qkActive: boolean;
  onCancelQ: (r: LiveRequest) => void;
  onChanged: () => void;
  base: string;
  ask: (r: AuthorizeRequest) => void;
}) {
  const open = snap.requests.filter((r) => r.state === 'pending' || r.state === 'ready');
  const hist = snap.requests.filter((r) => !(r.state === 'pending' || r.state === 'ready'));
  const [asset, setAsset] = useState<Address>(snap.balances[0]?.asset ?? zeroAddress);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [delay, setDelay] = useState<bigint>(snap.config.defaultDrip);
  const [errs, setErrs] = useState<{ to?: string; amount?: string; delay?: string }>({});
  const a = assetOf(snap, asset);
  const reserved = open.filter((r) => r.asset.toLowerCase() === asset.toLowerCase()).reduce((s, r) => s + r.amount, 0n);
  const available = a.amount > reserved ? a.amount - reserved : 0n;
  const delays = [snap.config.defaultDrip, 86400n, 3n * 86400n, MAX_DELAY].filter((d, i, arr) => d >= snap.config.defaultDrip && arr.indexOf(d) === i).sort((x, y) => Number(x - y));

  function review(e: React.FormEvent) {
    e.preventDefault();
    const dest = checkAddress(to);
    const v = parseAmount(amount, a.decimals);
    const next: typeof errs = {};
    if (!v || v <= 0n) next.amount = 'Enter an amount greater than zero.';
    else if (v > available) next.amount = `Only ${fmtAmount(available, a.decimals)} ${a.symbol} is available to request.`;
    if (!dest) next.to = 'Enter a destination address: 0x followed by 40 hex characters.';
    if (delay < snap.config.defaultDrip) next.delay = `The delay cannot be shorter than this vault’s default Drip (${dripLabel(snap.config.defaultDrip)}).`;
    setErrs(next);
    if (Object.keys(next).length) return;
    const intent: QIntent = { type: 'request', asset, to: dest!, amount: v!, delay };
    ask({
      intent,
      title: 'Authorize this withdrawal',
      rows: [
        { k: 'Action', v: 'Request withdrawal' },
        { k: 'Asset', v: a.symbol },
        { k: 'Amount', v: <span className="num">{fmtAmount(v!, a.decimals)}</span> },
        { k: 'Destination', v: <span className="addr">{dest}</span> },
        { k: 'Drip', v: dripLabel(delay) },
      ],
      note: 'After the Drip, anyone can execute this request. You can cancel it with your Q-Key until then.',
      label: `Withdrawal of ${fmtAmount(v!, a.decimals)} ${a.symbol}`,
    });
  }

  return (
    <>
      <section aria-labelledby="wO">
        <h2 className="h-sec" id="wO">
          Open requests
        </h2>
        {open.length ? (
          open.map((r) => <RequestCard key={String(r.id)} r={r} snap={snap} now={now} hasQKey={qkActive} onCancelQ={onCancelQ} onChanged={onChanged} detailHref={`${base}/withdrawals/${r.id}`} />)
        ) : (
          <p className="muted">No open requests.</p>
        )}
      </section>
      <form className="card" onSubmit={review} noValidate aria-labelledby="wN" style={{ marginTop: 16 }}>
        <h2 className="card__title" id="wN">
          New withdrawal
        </h2>
        {!qkActive && <p className="note">Requesting a withdrawal needs this vault&apos;s Q-Key on this device.</p>}
        <div className="field">
          <label className="field__label" htmlFor="wAsset">
            Asset
          </label>
          <select className="input" id="wAsset" value={asset} onChange={(e) => setAsset(e.target.value as Address)}>
            {snap.balances.map((b) => (
              <option key={b.asset} value={b.asset}>
                {b.symbol} · {fmtAmount(b.amount, b.decimals)} in vault
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="wTo">
            Destination
          </label>
          <input className="input input--addr" id="wTo" spellCheck={false} autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={errs.to ? true : undefined} />
          {errs.to && <p className="field__error">{errs.to}</p>}
        </div>
        <div className="field">
          <label className="field__label" htmlFor="wAmt">
            Amount
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" id="wAmt" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={errs.amount ? true : undefined} />
            <button className="btn btn--line btn--sm" type="button" onClick={() => setAmount(fmtAmount(available, a.decimals, a.decimals).replace(/,/g, ''))}>
              Max
            </button>
          </div>
          {errs.amount ? <p className="field__error">{errs.amount}</p> : <p className="field__help">Available: {fmtAmount(available, a.decimals)} {a.symbol}</p>}
        </div>
        <div className="field">
          <label className="field__label" htmlFor="wDelay">
            Delay
          </label>
          <select className="input" id="wDelay" value={delay.toString()} onChange={(e) => setDelay(BigInt(e.target.value))}>
            {delays.map((d) => (
              <option key={d.toString()} value={d.toString()}>
                {dripLabel(d)}
                {d === snap.config.defaultDrip ? ' (default Drip)' : ''}
              </option>
            ))}
          </select>
          {errs.delay && <p className="field__error">{errs.delay}</p>}
        </div>
        <div className="formfoot">
          <button className="btn btn--amber" type="submit" disabled={!qkActive} data-primary>
            Review and authorize
          </button>
        </div>
      </form>
      <section aria-labelledby="wH">
        <h2 className="h-sec" id="wH">
          History
        </h2>
        {hist.length ? (
          hist.map((r) => <RequestCard key={String(r.id)} r={r} snap={snap} now={now} hasQKey={qkActive} onCancelQ={onCancelQ} onChanged={onChanged} detailHref={`${base}/withdrawals/${r.id}`} />)
        ) : (
          <p className="muted">No closed requests yet.</p>
        )}
      </section>
    </>
  );
}

function Security({ snap, now, keys, onPrepared, qk, qkActive, ask, onChanged }: { snap: VaultSnapshot; now: bigint; keys: StoredQKey[]; onPrepared: () => void; qk: StoredQKey | null; qkActive: boolean; ask: (r: AuthorizeRequest) => void; onChanged: () => void }) {
  const c = snap.config;
  const [kind, setKind] = useState<number>(ChangeKind.BACKUP);
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [tokenAddr, setTokenAddr] = useState('');
  const [tokenErr, setTokenErr] = useState('');
  const pendingKinds = useMemo(() => new Set(snap.pending.filter((p) => !p.inEffect).map((p) => p.kind)), [snap.pending]);
  const total = snap.balances.reduce((n, b) => n + (b.amount > 0n ? 1 : 0), 0);
  const openCount = snap.requests.filter((r) => r.state === 'pending' || r.state === 'ready').length;
  const lowKeys = snap.keysUsed >= FIRST_RESERVED_LEAF;

  function queue(e: React.FormEvent) {
    e.preventDefault();
    const name = ['BACKUP', 'ROOT', 'TK_ADD', 'TK_REMOVE', 'CANCEL_ADDR', 'ASSET_REMOVE'][kind];
    if (pendingKinds.has(kind)) return setErr(`A ${CHANGE_LABEL[name].toLowerCase()} change is already pending.`);
    const a = checkAddress(value);
    if (!a) return setErr('Enter an address: 0x followed by 40 hex characters.');
    if (kind === ChangeKind.TK_ADD && c.timekeepers.length >= MAX_TIMEKEEPERS) return setErr('A vault can have up to 3 Timekeepers.');
    if (kind === ChangeKind.TK_REMOVE && !c.timekeepers.some((t) => t.toLowerCase() === a.toLowerCase())) return setErr('This address is not a Timekeeper of this vault.');
    if (kind === ChangeKind.ASSET_REMOVE && !c.assets.some((t) => t.toLowerCase() === a.toLowerCase())) return setErr('This token is not covered by Spill.');
    if (kind === ChangeKind.CANCEL_ADDR && a === c.backup) return setErr('The cancel-only address must differ from the backup address.');
    setErr('');
    ask({
      intent: { type: 'queueChange', kind, data: encodeChangeData(kind as never, a) },
      title: 'Authorize this change',
      rows: [
        { k: 'Change', v: CHANGE_LABEL[name] },
        { k: 'New value', v: <span className="addr">{a}</span> },
        { k: 'Applies after', v: duration(MAX_DELAY) },
      ],
      note:
        kind === ChangeKind.BACKUP
          ? 'Until it applies, Emergency Spill still sends to the current backup address.'
          : 'Until it applies, the current configuration stays in force. You can cancel the change before then.',
      label: `Change queued: ${CHANGE_LABEL[name]}`,
    });
  }

  async function addAsset(e: React.FormEvent) {
    e.preventDefault();
    const t = checkAddress(tokenAddr);
    if (!t) return setTokenErr('Enter a token address: 0x followed by 40 hex characters.');
    if (c.assets.some((x) => x.toLowerCase() === t.toLowerCase())) return setTokenErr('This token is already covered by Spill.');
    if (c.assets.length >= MAX_ASSETS) return setTokenErr(`Spill covers at most ${MAX_ASSETS} assets.`);
    const m = await tokenMeta(t);
    setTokenErr('');
    ask(addAssetRequest(t, m));
  }

  function spill() {
    ask({
      intent: { type: 'spill' },
      danger: true,
      title: 'Spill everything to backup?',
      lede: 'Every asset covered by Spill moves to the backup address in one transaction.',
      rows: [
        ...snap.balances.map((b) => ({ k: b.symbol, v: <span className="num">{fmtAmount(b.amount, b.decimals)}</span> })),
        { k: 'Destination', v: <span className="addr">{c.backup}</span> },
        { k: 'Open withdrawals', v: openCount ? `${openCount} will be closed` : 'None' },
      ],
      note: 'If a token refuses the transfer, it stays in the vault and the result lists it.',
      confirmLabel: 'Authorize and spill',
      label: 'Emergency Spill',
    });
  }

  return (
    <>
      <section className="card" aria-labelledby="scT">
        <h2 className="card__title" id="scT">
          Vault configuration
        </h2>
        <dl className="kv">
          <dt>Q-Key</dt>
          <dd>
            <b className="num">{short(c.root)}</b>
            <p>
              {snap.keysLeft} of {LEAVES} one-time keys left · key epoch {c.keyEpoch.toString()}
            </p>
            {qk && qkActive && (
              <button className="btn btn--line btn--sm" type="button" onClick={() => downloadSealed(qk)}>
                Download Q-Key backup again
              </button>
            )}
          </dd>
          <dt>Default Drip</dt>
          <dd>{dripLabel(c.defaultDrip)}</dd>
          <dt>Backup address</dt>
          <dd className="addr">{c.backup}</dd>
          <dt>Cancel-only address</dt>
          <dd className="addr">{c.cancelAddr ?? 'None'}</dd>
          <dt>Timekeepers</dt>
          <dd>{c.timekeepers.length ? c.timekeepers.map((t) => <span key={t} className="addr" style={{ display: 'block' }}>{t}</span>) : 'None'}</dd>
          <dt>Maximum delay</dt>
          <dd>{duration(MAX_DELAY)}</dd>
        </dl>
      </section>

      <section aria-labelledby="pcT">
        <h2 className="h-sec" id="pcT">
          Pending changes
        </h2>
        {snap.pending.length ? (
          <ul className="roles card">
            {snap.pending.map((p) => (
              <li className="role" key={p.kind}>
                <div className="role__who">
                  <div>
                    <b>{CHANGE_LABEL[p.name]}</b>
                    <p>
                      {p.name === 'ROOT' ? <span className="num">{short(p.value)}</span> : <span className="addr">{p.value}</span>}
                      <br />
                      {p.inEffect ? 'In effect now.' : `${countdown(p.effectiveAt - now)} until it applies (${when(p.effectiveAt)}).`}
                    </p>
                  </div>
                </div>
                {!p.inEffect && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <button
                      className="btn btn--line btn--sm"
                      type="button"
                      disabled={!qkActive}
                      onClick={() =>
                        ask({
                          intent: { type: 'cancelChange', kind: p.kind },
                          title: 'Cancel this change?',
                          lede: 'The current value stays in force.',
                          rows: [{ k: 'Change', v: CHANGE_LABEL[p.name] }],
                          label: `Change cancelled: ${CHANGE_LABEL[p.name]}`,
                          confirmLabel: 'Cancel with Q-Key',
                        })
                      }
                    >
                      Cancel with Q-Key
                    </button>
                    {c.cancelAddr && (
                      <WalletAction
                        label="Cancel from cancel-only address"
                        busyLabel="Cancelling…"
                        vault={snap.address}
                        functionName="cancelChangeByAddress"
                        args={[p.kind]}
                        disabled={p.name === 'CANCEL_ADDR'}
                        why={p.name === 'CANCEL_ADDR' ? 'The cancel-only address cannot cancel its own replacement.' : null}
                        onDone={onChanged}
                      />
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No pending changes.</p>
        )}
      </section>

      <form className="card" onSubmit={queue} noValidate aria-labelledby="qcT" style={{ marginTop: 16 }}>
        <h2 className="card__title" id="qcT">
          Queue a change
        </h2>
        <p className="card__sub">Sensitive changes apply after {duration(MAX_DELAY)}, so a stolen Q-Key cannot redirect funds quietly.</p>
        <div className="field">
          <label className="field__label" htmlFor="ck">
            Change
          </label>
          <select className="input" id="ck" value={kind} onChange={(e) => setKind(Number(e.target.value))}>
            <option value={ChangeKind.BACKUP}>Change backup address</option>
            <option value={ChangeKind.TK_ADD}>Add Timekeeper</option>
            <option value={ChangeKind.TK_REMOVE}>Remove Timekeeper</option>
            <option value={ChangeKind.CANCEL_ADDR}>Replace cancel-only address</option>
            <option value={ChangeKind.ASSET_REMOVE}>Remove asset from Spill</option>
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="cv">
            {kind === ChangeKind.ASSET_REMOVE ? 'Token address' : 'Address'}
          </label>
          <input className="input input--addr" id="cv" spellCheck={false} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
          {err && <p className="field__error">{err}</p>}
        </div>
        <div className="formfoot">
          <button className="btn btn--navy btn--sm" type="submit" disabled={!qkActive || lowKeys}>
            Review change
          </button>
        </div>
      </form>

      <form className="card" onSubmit={addAsset} noValidate aria-labelledby="aaT" style={{ marginTop: 16 }}>
        <h2 className="card__title" id="aaT">
          Assets covered by Spill
        </h2>
        <p className="card__sub">
          {c.assets.length} of {MAX_ASSETS}:{' '}
          {snap.balances.map((b) => b.symbol).join(', ')}. Adding an asset takes effect immediately.
        </p>
        <div className="field">
          <label className="field__label" htmlFor="ta">
            Token address
          </label>
          <input className="input input--addr" id="ta" spellCheck={false} autoComplete="off" value={tokenAddr} onChange={(e) => setTokenAddr(e.target.value)} />
          {tokenErr && <p className="field__error">{tokenErr}</p>}
        </div>
        <div className="formfoot">
          <button className="btn btn--line btn--sm" type="submit" disabled={!qkActive || lowKeys}>
            Add asset
          </button>
        </div>
      </form>

      <Rotate snap={snap} now={now} keys={keys} qkActive={qkActive} ask={ask} onPrepared={onPrepared} />

      <Notifications vault={snap.address} assets={snap.balances} />

      <section className="card spill" aria-labelledby="spT" style={{ marginTop: 16 }}>
        <h2 className="card__title" id="spT">
          Emergency Spill
        </h2>
        <p className="card__sub">
          Sends every asset covered by Spill to the backup address <span className="num">{short(c.backup)}</span> and closes every open withdrawal. Uses one one-time key.
        </p>
        <button className="btn btn--danger btn--sm" type="button" onClick={spill} disabled={!qkActive || total === 0}>
          Emergency Spill…
        </button>
        {total === 0 && <p className="field__help">The vault is empty, so there is nothing to spill.</p>}
      </section>
    </>
  );
}

function downloadSealed(qk: StoredQKey) {
  const blob = new Blob([JSON.stringify(qk.sealed, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName(qk.root as Hex);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

