import { ENV_COPY } from '@/config/envCopy';
import type { Metadata } from 'next';
import { PageFrame } from '@/components/site/PageFrame';
import { OPEN_GRAPH, QEEP_ENV, SITE_URL } from '@/config/env';

/*
 * /how-it-works (DR-25, AC-46). The steps, the roles matrix, and "QEEP is not" reuse approved copy from
 * qeep-v2x1.html. "Good to know" states limits enforced by the contracts and the app; that copy still needs
 * Product Owner and Legal review.
 */
const DESCRIPTION =
  'How a QEEP vault works: set up a Q-Key, deposit, request a withdrawal, wait out the Drip, cancel or execute, and Spill in an emergency.';

export const metadata: Metadata = {
  title: 'How it works · QEEP',
  description: DESCRIPTION,
  alternates: SITE_URL ? { canonical: '/how-it-works' } : undefined,
  openGraph: { ...OPEN_GRAPH, title: 'How it works · QEEP', description: DESCRIPTION, url: '/how-it-works' },
};

const STEPS: [string, string][] = [
  ['Set up', 'Create a Q-Key on your device, then pick a default Drip, a backup address, and optional Timekeepers.'],
  ['Deposit', 'Send assets to the vault address like any other transfer. No Q-Key needed.'],
  ['Request', 'Sign the asset, destination, amount, and delay with an unused one-time key. The Drip starts.'],
  ['Drip', 'Every withdrawal waits out a Drip before anything can move. While it waits, you can cancel it and the funds never leave the vault.'],
  ['Cancel during the Drip, or wait, then execute', 'You change your mind, or something looks wrong: the request closes and nothing leaves the vault. Otherwise, after the Drip, anyone can send the execute transaction. The asset, amount, and destination stay fixed.'],
  ['Spill', 'One authorization moves every supported asset to the backup address you set in advance.'],
];

const FACTS: [string, string][] = [
  ['1,024 one-time keys.', 'Each action signed with your Q-Key uses one, and the vault rejects a key it has already seen. When 64 are left, the app suggests a new Q-Key.'],
  ['Changes wait 7 days.', 'A new backup address, a new Q-Key, and Timekeeper changes apply only after the maximum delay, and you can cancel them before then.'],
  ['One extension per request.', 'A Timekeeper can add up to 8 hours, once. It cannot cancel, send, or redirect anything.'],
  ['Your Q-Key backup is the only recovery.', 'Without the Q-Key and its backup, funds in the vault cannot be moved. Nobody can recover a lost Q-Key, including QEEP.'],
  ['Spill covers listed assets.', 'A vault lists up to 16 assets for Spill, ETH included. If one transfer fails, the others still go through and the failed asset stays in the vault.'],
  ['Token issuers keep their own controls.', 'Some tokens, such as Stock Tokens, let their issuer pause transfers or restrict addresses. A vault cannot override that.'],
  ...(QEEP_ENV === 'mainnet' ? [['The beta limits ETH.', 'New vaults can hold a limited amount of ETH while the beta runs. The app shows the limit before you deposit. It does not cover tokens, so keep those amounts small too.'] as [string, string]] : []),
];

const ACTIONS = ['Request', 'Cancel', 'Extend delay', 'Execute', 'Spill', 'Change settings'];
const ROLES: [string, string, (string | null)[]][] = [
  ['You, with your Q-Key', 'One-time, hash-based signatures', ['Yes', 'Yes, while the Drip runs', null, null, 'Yes, to backup only', 'Yes, after the maximum delay']],
  ['Cancel-only address', 'A separate key that can only say no', [null, 'Yes, while the Drip runs', null, null, null, null]],
  ['Timekeeper', 'A watcher you choose', [null, null, 'Yes, once, within a limit', null, null, null]],
  ['Anyone', 'A relayer, a bot, or you', [null, null, null, 'Yes, after the Drip, details fixed', null, null]],
  ['Regular wallet key', 'The key a drainer steals', [null, null, null, null, null, null]],
];

export default function HowItWorksPage() {
  return (
    <PageFrame>
      <h1>How it works</h1>
      <p className="page__lede">A personal vault with hash-based authorization and a withdrawal delay you control.</p>

      <h2>From setup to Spill.</h2>
      <ol className="page__steps">
        {STEPS.map(([t, d]) => (
          <li key={t}><b>{t}</b><p>{d}</p></li>
        ))}
      </ol>

      <h2>Who can do what.</h2>
      <p className="page__lede">
        Only your Q-Key can start a withdrawal. Everyone else can slow it down, stop it, or carry out exactly what you already
        approved. A regular wallet key can do none of it.
      </p>
      <div className="matrix-wrap">
        <table className="htable">
          <caption className="sr-only">Which party can take which action on a QEEP vault</caption>
          <thead>
            <tr><th scope="col">Party</th>{ACTIONS.map((a) => <th scope="col" key={a}>{a}</th>)}</tr>
          </thead>
          <tbody>
            {ROLES.map(([who, sub, cells]) => (
              <tr key={who}>
                <th scope="row"><b>{who}</b><span>{sub}</span></th>
                {cells.map((c, i) => <td key={ACTIONS[i]}>{c ?? 'No'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Good to know.</h2>
      <ul>
        {FACTS.map(([t, d]) => (
          <li key={t}><b>{t}</b> {d}</li>
        ))}
      </ul>

      <h2>QEEP is not</h2>
      <ul>
        <li><b>A token</b>, a yield product, or an investment.</li>
        <li><b>A claim about the chain.</b> The consensus, sequencer, and bridge of Robinhood Chain are outside QEEP’s control.</li>
        <li><b>A guarantee.</b> No vault is beyond attack, which is why there is a delay and a Spill.</li>
        <li><b>Affiliated with Robinhood.</b> “Built on” describes the network, nothing more.</li>
        <li>{ENV_COPY ? <><b>{ENV_COPY.notReleased.b}</b> {ENV_COPY.notReleased.text}</> : <><b>Released.</b> This is a design prototype. Nothing on this site holds or moves a real asset.</>}</li>
      </ul>
      <div className="formfoot" style={{ marginTop: 28 }}>
        <a className="btn btn--amber" href="/demo/overview">Open the demo vault</a>
        <a className="btn btn--quiet" href="/">Back to website</a>
      </div>
    </PageFrame>
  );
}
