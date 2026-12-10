'use client';

import { useState } from 'react';
import { TX_STAGES, type TxStage, type ViewerRole } from '@/vault/types';

/*
 * Live UI states as labelled mocks (P1 step 4). Each card shows how a live view will look in one
 * cross-flow state from USER_FLOWS.md section 6. Nothing here connects a wallet, reads a chain,
 * signs, stores a Q-Key, or recovers anything. Copy marked (new) there needs Product Owner approval.
 */
const EX_VAULT = '0x0000000000000000000000000000000000000001';

function Mock({ children }: { children: React.ReactNode }) {
  return <span className="mock">Mock state{children ? <> · {children}</> : null}</span>;
}

function Card({ id, title, xs, children }: { id: string; title: string; xs: string; children: React.ReactNode }) {
  return (
    <section className="state-card" aria-labelledby={id} data-testid={'state-' + id}>
      <Mock>{xs}</Mock>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

export function TxStatus({ stage }: { stage: TxStage }) {
  const idx = TX_STAGES.findIndex((s) => s.stage === stage);
  return (
    <ol className="txsteps" aria-label="Transaction status">
      {TX_STAGES.map((s, i) => (
        <li key={s.stage} className={i < idx || stage === 'confirmed' ? 'is-done' : i === idx ? 'is-now' : ''} aria-current={i === idx ? 'step' : undefined}>
          <i aria-hidden="true" />
          {s.label}
          {s.stage === 'submitted' && i <= idx ? <span className="num soft"> · hash 0x… (example)</span> : null}
        </li>
      ))}
    </ol>
  );
}

const ROLE_COPY: Record<ViewerRole, string> = {
  owner: 'You, with your Q-Key',
  'cancel-only': 'Cancel-only address',
  timekeeper: 'Timekeeper',
  anyone: 'Anyone',
};

/** AC-30: a wallet only sees the action its role allows. Q-Key actions also need the unlocked Q-Key. */
export function RoleActions({ role, ready }: { role: ViewerRole; ready: boolean }) {
  const can = {
    cancelQ: role === 'owner' && !ready,
    cancelA: role === 'cancel-only' && !ready,
    extend: role === 'timekeeper' && !ready,
    execute: ready,
  };
  return (
    <ul className="roles" aria-label={'Actions for ' + ROLE_COPY[role]}>
      <li className="role"><div className="role__who"><div><b>You, with your Q-Key</b><p>Cancel while the Drip is running.</p></div></div>
        <button className="btn btn--line btn--sm" type="button" disabled>{can.cancelQ ? 'Cancel with Q-Key (mock)' : 'Cancel with Q-Key'}</button></li>
      <li className="role"><div className="role__who"><div><b>Cancel-only address</b><p>Only this wallet can cancel from here.</p></div></div>
        <button className="btn btn--line btn--sm" type="button" disabled>{can.cancelA ? 'Cancel from this address (mock)' : 'Cancel from this address'}</button></li>
      <li className="role"><div className="role__who"><div><b>Timekeeper</b><p>Extend once, within the limit.</p></div></div>
        <button className="btn btn--line btn--sm" type="button" disabled>{can.extend ? 'Extend delay (mock)' : 'Extend delay'}</button></li>
      <li className="role"><div className="role__who"><div><b>Anyone</b><p>Execute after the Drip, details fixed.</p></div></div>
        <button className="btn btn--line btn--sm" type="button" disabled>{can.execute ? 'Execute withdrawal (mock)' : 'Execute withdrawal'}</button></li>
    </ul>
  );
}

export function LiveStates() {
  const [stage, setStage] = useState<TxStage>('wallet');
  const [role, setRole] = useState<ViewerRole>('timekeeper');
  return (
    <>
      <div className="banner banner--info" role="note">
        <p>
          <b>Every state on this page is a mock.</b> There is no wallet connection, no chain activity, no signing, and no Q-Key
          storage or recovery in this build.
        </p>
      </div>
      <div className="page__grid">
        <Card id="xs01" title="Wrong network" xs="XS-01">
          <p><span className="netchip netchip--bad"><i aria-hidden="true" />Wrong network</span></p>
          <div className="banner banner--warn" role="status"><p>Switch to Robinhood Chain. Write actions stay disabled until then.</p></div>
          <button className="btn btn--amber btn--sm" type="button" disabled>Request withdrawal</button>
        </Card>
        <Card id="xs02" title="Signing or wallet rejected" xs="XS-02">
          <p>That did not go through. The wallet rejected the transaction.</p>
          <p className="small">Sending again reuses the same signed payload and the same one-time key.</p>
          <button className="btn btn--line btn--sm" type="button" disabled>Send again</button>
        </Card>
        <Card id="xs03" title="Stale data" xs="XS-03">
          <div className="banner" role="status"><p>Syncing. Showing data from block 1,234,567 (example).</p></div>
          <p className="small">Signing and request status are read from the chain, never from this data.</p>
        </Card>
        <Card id="xs04" title="Pending confirmation" xs="XS-04">
          <TxStatus stage={stage} />
          <div className="formfoot" style={{ marginTop: 12 }}>
            {TX_STAGES.map((s) => (
              <button key={s.stage} className="btn btn--quiet btn--sm" type="button" aria-pressed={stage === s.stage} onClick={() => setStage(s.stage)}>
                {s.label}
              </button>
            ))}
          </div>
        </Card>
        <Card id="xs05" title="Q-Key locked or missing" xs="XS-05">
          <div className="dlg__key"><p><b>Unlock Q-Key</b> to authorize. The passphrase never leaves this device.</p></div>
          <div className="field" style={{ marginTop: 12 }}>
            <label className="field__label" htmlFor="mockPass">Passphrase</label>
            <input className="input" id="mockPass" type="password" autoComplete="off" disabled placeholder="Disabled in this build" />
          </div>
          <p className="small">This device has no Q-Key for this vault. Restore from backup.</p>
        </Card>
        <Card id="xs06" title="Offline" xs="XS-06">
          <div className="banner banner--warn" role="status"><p>Offline. Showing the last data with its time. Every write action is disabled.</p></div>
        </Card>
        <Card id="xs07" title="RPC failure" xs="XS-07">
          <p>We could not read this vault from the network.</p>
          <button className="btn btn--line btn--sm" type="button" disabled>Try again</button>
        </Card>
        <Card id="open" title="Open an existing vault" xs="UF-03, UF-05">
          <p className="small">Vault <span className="addr">{EX_VAULT}</span> (example), opened in read mode.</p>
          <p className="small">Q-Key actions ask to unlock first. Execute, cancel-only, and extend use the visitor&apos;s own wallet.</p>
        </Card>
        <Card id="backup" title="Back up your Q-Key" xs="UF-04 step 2">
          <p className="small">Without the Q-Key and its backup, funds cannot be moved.</p>
          <div className="field"><label className="field__label" htmlFor="mockNewPass">Create a passphrase</label>
            <input className="input" id="mockNewPass" type="password" disabled placeholder="Disabled in this build" /></div>
          <button className="btn btn--line btn--sm" type="button" disabled>Download Q-Key backup</button>
        </Card>
        <Card id="restore" title="Restore from Q-Key backup" xs="UF-06">
          <div className="field"><label className="field__label" htmlFor="mockFile">Q-Key backup file</label>
            <input className="input" id="mockFile" type="file" disabled /></div>
          <p className="small">Use one device to sign. Stop using the Q-Key on any other device.</p>
        </Card>
        <Card id="roles" title="Role-specific actions" xs="AC-30">
          <div className="formfoot" style={{ marginBottom: 10 }}>
            {(Object.keys(ROLE_COPY) as ViewerRole[]).map((r) => (
              <button key={r} className="btn btn--quiet btn--sm" type="button" aria-pressed={role === r} onClick={() => setRole(r)}>
                {ROLE_COPY[r]}
              </button>
            ))}
          </div>
          <p className="small">Connected as: <b>{ROLE_COPY[role]}</b> (mock). The action this role may take is marked; all buttons stay disabled.</p>
          <RoleActions role={role} ready={role === 'anyone'} />
        </Card>
      </div>
    </>
  );
}
