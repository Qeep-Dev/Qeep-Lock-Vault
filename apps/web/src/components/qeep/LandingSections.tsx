/*
 * Ported from qeep-v2x1.html (lines 1170-1649) by a one-time HTML-to-JSX conversion.
 * Copy, structure, ids, and classes are kept identical to the approved prototype;
 * the runtime in src/demo/runtime.js drives them exactly as the prototype script did.
 */
import type { CSSProperties } from 'react';
import type { LandingHtml } from '@/demo/templates';
import { ENV_COPY } from '@/config/envCopy';
export function Island({ launchHref }: { launchHref: string }) {
  return (
    <>
      <header className="island" id="siteHeader" data-theme="ivory" data-solid="0" data-dive="0">
        <div className="island__in">
          <a className="wordmark" href="#top" aria-label="QEEP home">
            <svg className="wordmark__glyph" viewBox="0 0 32 38" aria-hidden="true">
              <path d="M9.4 15.5v-5a6.6 6.6 0 0 1 13.2 0v5" fill="none" stroke="currentColor" strokeWidth="4.2" />
              <circle cx="16" cy="24.4" r="9" fill="none" stroke="currentColor" strokeWidth="6.4" />
              <path d="m18.8 26.8 6.2 7" stroke="#F4B544" strokeWidth="5.4" strokeLinecap="round" />
            </svg>
            <span>
              QEEP
            </span>
          </a>
          <nav className="site-nav" aria-label="Primary">
            <a href="#drip" data-spy="drip">
              How it works
            </a>
            {' '}
            <a href="#security" data-spy="security">
              Security
            </a>
            {' '}
            <a href="#tech" data-spy="tech">
              Architecture
            </a>
            {' '}
            <a href="#roadmap" data-spy="roadmap">
              Roadmap
            </a>
          </nav>
          <div className="island__end">
            <a className="island__live" id="islandLive" href="#drip" tabIndex={-1} aria-hidden="true" />
            {' '}
            <a className="btn btn--amber island__cta" id="launchApp" href={launchHref}>
              Launch App
            </a>
          </div>
        </div>
        <span className="site-header__bar" aria-hidden="true" />
      </header>
    </>
  );
}

export function Portal({ html }: { html: LandingHtml }) {
  return (
    <>
      <div className="portal" id="portal">
        <section className="hero" id="top">
          <div className="wrap hero__grid">
            <div className="hero__copy">
              <h1>
                <span className="ln" style={{ '--i': '0' } as CSSProperties}>
                  <span>
                    Qeep it.
                  </span>
                </span>
                {' '}
                <span className="ln" style={{ '--i': '1' } as CSSProperties}>
                  <span>
                    Even from
                  </span>
                </span>
                {' '}
                <span className="ln" style={{ '--i': '2' } as CSSProperties}>
                  <span>
                    quantum.
                  </span>
                </span>
              </h1>
              <p className="hero__lede rise" style={{ '--i': '4' } as CSSProperties}>
                A personal vault with hash-based authorization and a withdrawal delay you control.
              </p>
              <div className="hero__cta rise" style={{ '--i': '5' } as CSSProperties}>
                <button className="btn btn--amber btn--lg" type="button" id="heroCta" data-action="landing-start" data-from="hero">
                  Try the withdrawal demo{' '}
                  <svg className="ic" aria-hidden="true">
                    <use href="#i-arrow-right" />
                  </svg>
                </button>
                {' '}
                <a className="btn btn--quiet" href="/demo/overview">
                  Open the demo vault
                </a>
              </div>
              <p className="hero__who rise" style={{ '--i': '6' } as CSSProperties}>
                For people who hold ETH, tokens, and tokenized stocks for years.
              </p>
            </div>
            <div className="stage">
              <div className="rosette" id="rosette" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html.rosette }} />
              <div className="scene" id="scene" data-anchor="hero" data-mood="idle" data-three="pending" data-arc="off" data-badge="off">
                <svg className="mascot-svg" id="mascotSvg" viewBox="-150 -182.5 300 320" role="img" aria-label="The QEEP mascot: a closed navy padlock shaped like the letter Q, with an amber tail and two small eyes.">
                  <defs>
                    <radialGradient id="mgBody" cx="30%" cy="22%" r="85%">
                      <stop offset="0" stopColor="#24375A" />
                      <stop offset=".4" stopColor="#15243B" />
                      <stop offset="1" stopColor="#0E1A2D" />
                    </radialGradient>
                    <linearGradient id="mgShackle" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0" stopColor="#21334F" />
                      <stop offset=".45" stopColor="#15243B" />
                      <stop offset="1" stopColor="#0D1829" />
                    </linearGradient>
                    <linearGradient id="mgTail" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#FACB6C" />
                      <stop offset="1" stopColor="#EEA833" />
                    </linearGradient>
                    <mask id="mmHole" maskUnits="userSpaceOnUse" x="-150" y="-182.5" width="300" height="320">
                      <rect x="-150" y="-182.5" width="300" height="320" fill="#fff" />
                      <ellipse cx="3" cy="0" rx="24.5" ry="32" fill="#000" />
                    </mask>
                    <filter id="mfBlur" x="-40%" y="-300%" width="180%" height="700%">
                      <feGaussianBlur stdDeviation="7" />
                    </filter>
                  </defs>
                  <ellipse cx="8" cy="103" rx="106" ry="9" fill="#5A4218" opacity=".3" filter="url(#mfBlur)" />
                  <path d="M-38.9-76v-31a38.9 44 0 0 1 77.8 0v31" fill="none" stroke="url(#mgShackle)" strokeWidth="29" />
                  <g mask="url(#mmHole)">
                    <ellipse cx="0" cy="0" rx="92" ry="100" fill="#0B1525" />
                    <ellipse cx="-7" cy="0" rx="85" ry="98.6" fill="url(#mgBody)" />
                    <ellipse cx="-3" cy="0" rx="31" ry="35" fill="#0C1728" />
                  </g>
                  <g transform="translate(31 54) rotate(52.9)">
                    <rect x="-35" y="-10" width="78" height="29" rx="10" fill="#D2901F" />
                    <rect x="-39" y="-14.5" width="78" height="29" rx="10" fill="url(#mgTail)" />
                  </g>
                  <g className="ms-eye">
                    <ellipse cx="-36.6" cy="-59" rx="8.4" ry="16.5" fill="#FBF6EA" />
                    <ellipse className="ms-pupil" cx="-35.4" cy="-60" rx="4.2" ry="5.6" fill="#101D32" />
                  </g>
                  <g className="ms-eye">
                    <ellipse cx="-1.3" cy="-59" rx="8.4" ry="16.5" fill="#FBF6EA" />
                    <ellipse className="ms-pupil" cx="-0.1" cy="-60" rx="4.2" ry="5.6" fill="#101D32" />
                  </g>
                </svg>
                {' '}
                <svg className="scene__fx" viewBox="-150 -182.5 300 320" aria-hidden="true">
                  <path className="fx-track" d="M-101.1-84.8A132 132 0 0 1 125.5-40.8" />
                  <path className="fx-arc" id="fxArc" pathLength="100" d="M-101.1-84.8A132 132 0 0 1 125.5-40.8" />
                  <g className="fx-badge">
                    <circle cx="98" cy="-132" r="17" fill="#101D32" />
                    <path d="m90.4-131.6 5.2 5.2 10.2-10.6" fill="none" stroke="#F7F4ED" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                </svg>
              </div>
              <div className="wcard" id="heroCard" data-region dangerouslySetInnerHTML={{ __html: html.heroCard }} />
            </div>
          </div>
          <dl className="wrap facts rise" style={{ '--i': '8' } as CSSProperties}>
            <div>
              <dt>
                Authorization
              </dt>
              <dd>
                Hash-based, one-time signatures
              </dd>
            </div>
            <div>
              <dt>
                Delay
              </dt>
              <dd>
                1 hour to 7 days, set by you
              </dd>
            </div>
            <div>
              <dt>
                Assets
              </dt>
              <dd>
                ETH, ERC-20 tokens, Stock Tokens
              </dd>
            </div>
            <div>
              <dt>
                Network
              </dt>
              <dd>
                Built on Robinhood Chain
              </dd>
            </div>
          </dl>
        </section>
        <section className="vault on-navy" id="drip" data-theme="navy" aria-labelledby="dripTitle">
          <div className="wrap vault__in">
            <div className="vault__copy">
              <h2 id="dripTitle">
                Time to change your mind.
              </h2>
              <p className="vault__lede">
                Every withdrawal waits out a Drip before anything can move. While it waits, you can cancel it and the funds never leave the vault.
              </p>
              <div className="readout" id="dripPanel" data-region aria-label="Withdrawal demo" dangerouslySetInnerHTML={{ __html: html.panel }} />
            </div>
            <div className="dial" id="dial" data-anchor="dial" data-state="idle" data-mood="idle">
              <svg className="dial__svg" viewBox="0 0 400 400" role="img" aria-label="Drip dial: an arc around the QEEP mascot fills as the withdrawal delay runs.">
                <circle className="dial__face" cx="200" cy="200" r="150" />
                <g className="dial__ticks" id="dialTicks" dangerouslySetInnerHTML={{ __html: html.dialTicks }} />
                <circle className="dial__track" cx="200" cy="200" r="186" />
                <circle className="dial__arc" id="dialArc" cx="200" cy="200" r="186" pathLength="100" transform="rotate(-90 200 200)" />
                <g className="dial__hand" id="dialHand">
                  <circle cx="200" cy="14" r="9" />
                </g>
                <g className="dial__badge">
                  <circle cx="318" cy="92" r="22" fill="#F4B544" />
                  <path d="m308 92.5 7 7 13.5-14" fill="none" stroke="#101D32" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
                </g>
              </svg>
              {' '}
              <svg className="dial__fb" viewBox="-125 -178 250 300" aria-hidden="true">
                <use href="#qlock" x="-125" y="-178" width="250" height="300" />
              </svg>
            </div>
          </div>
        </section>
        <div className="portal__z" id="portalZ" aria-hidden="true" />
      </div>
    </>
  );
}

export function Roles() {
  return (
    <>
      <section className="roles2 on-navy" id="roles" data-theme="navy" aria-labelledby="rolesTitle">
        <div className="wrap roles2__in">
          <div className="roles2__head">
            <h2 id="rolesTitle" data-rv>
              Who can do what.
            </h2>
            <p data-rv style={{ '--i': '1' } as CSSProperties}>
              Only your Q-Key can start a withdrawal. Everyone else can slow it down, stop it, or carry out exactly what you already approved. A regular wallet key can do none of it.
            </p>
          </div>
          <table className="matrix" id="matrix">
            <caption>
              Which party can take which action on a QEEP vault
            </caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">
                    Party
                  </span>
                </th>
                <th scope="col">
                  Request
                </th>
                <th scope="col">
                  Cancel
                </th>
                <th scope="col">
                  Extend delay
                </th>
                <th scope="col">
                  Execute
                </th>
                <th scope="col">
                  Spill
                </th>
                <th scope="col">
                  Change settings
                </th>
              </tr>
            </thead>
            <tbody>
              <tr data-rv style={{ '--i': '0' } as CSSProperties}>
                <th scope="row">
                  <b>
                    You, with your Q-Key
                  </b>
                  <span>
                    One-time, hash-based signatures
                  </span>
                </th>
                <td className="is-yes" data-label="Request" style={{ '--c': '0' } as CSSProperties}>
                  <span className="yes">
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    Yes
                  </span>
                </td>
                <td className="is-yes" data-label="Cancel" style={{ '--c': '1' } as CSSProperties}>
                  <span className="yes">
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    Yes
                  </span>
                  <small>
                    while the Drip runs
                  </small>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td className="is-yes" data-label="Spill" style={{ '--c': '4' } as CSSProperties}>
                  <span className="yes">
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    Yes
                  </span>
                  <small>
                    to backup only
                  </small>
                </td>
                <td className="is-yes" data-label="Change settings" style={{ '--c': '5' } as CSSProperties}>
                  <span className="yes">
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    Yes
                  </span>
                  <small>
                    after the maximum delay
                  </small>
                </td>
              </tr>
              <tr data-rv style={{ '--i': '1' } as CSSProperties}>
                <th scope="row">
                  <b>
                    Cancel-only address
                  </b>
                  <span>
                    A separate key that can only say no
                  </span>
                </th>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td className="is-yes" data-label="Cancel" style={{ '--c': '1' } as CSSProperties}>
                  <span className="yes">
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    Yes
                  </span>
                  <small>
                    while the Drip runs
                  </small>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
              </tr>
              <tr data-rv style={{ '--i': '2' } as CSSProperties}>
                <th scope="row">
                  <b>
                    Timekeeper
                  </b>
                  <span>
                    A watcher you choose
                  </span>
                </th>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td className="is-yes" data-label="Extend delay" style={{ '--c': '2' } as CSSProperties}>
                  <span className="yes">
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    Yes
                  </span>
                  <small>
                    once, within a limit
                  </small>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
              </tr>
              <tr data-rv style={{ '--i': '3' } as CSSProperties}>
                <th scope="row">
                  <b>
                    Anyone
                  </b>
                  <span>
                    A relayer, a bot, or you
                  </span>
                </th>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td className="is-yes" data-label="Execute" style={{ '--c': '3' } as CSSProperties}>
                  <span className="yes">
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                  </span>
                  <span className="sr-only">
                    Yes
                  </span>
                  <small>
                    after the Drip, details fixed
                  </small>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
              </tr>
              <tr className="is-none" data-rv style={{ '--i': '4' } as CSSProperties}>
                <th scope="row">
                  <b>
                    Regular wallet key
                  </b>
                  <span>
                    The key a drainer steals
                  </span>
                </th>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="no" />
                  <span className="sr-only">
                    No
                  </span>
                </td>
                <td>
                  <span className="none-tag">
                    No vault authority
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export function Why() {
  return (
    <>
      <section className="threats arc-top" id="why" aria-labelledby="say">
        <div className="wrap threats__in">
          <h2 className="say" id="say">
            Today, one leaked key can empty a wallet in a single block. Later, a quantum computer could forge the signatures regular wallets rely on. QEEP is built for both:{' '}
            <mark>
              hash-based authorization
            </mark>
            , and{' '}
            <mark>
              time to say no
            </mark>
            .
          </h2>
          <div className="versus">
            <div className="vs" data-rv>
              <h3>
                A regular wallet
              </h3>
              <div className="vs__row">
                <span className="pill pill--bad">
                  Key leaks
                </span>
                {' '}
                <svg className="vs__arrow" viewBox="0 0 22 12" aria-hidden="true">
                  <path d="M1 6h19M15 1l5 5-5 5" />
                </svg>
                {' '}
                <span className="pill">
                  Transfer signed
                </span>
                {' '}
                <svg className="vs__arrow" viewBox="0 0 22 12" aria-hidden="true">
                  <path d="M1 6h19M15 1l5 5-5 5" />
                </svg>
                {' '}
                <span className="pill pill--bad">
                  Gone in one block
                </span>
              </div>
              <p>
                One key decides everything, and a transfer is final the moment it lands. There is no cancel.
              </p>
            </div>
            <div className="vs" data-rv style={{ '--i': '1' } as CSSProperties}>
              <h3>
                A QEEP vault
              </h3>
              <div className="vs__row">
                <span className="pill pill--mute">
                  Wallet key leaks
                </span>
                {' '}
                <svg className="vs__arrow" viewBox="0 0 22 12" aria-hidden="true">
                  <path d="M1 6h19M15 1l5 5-5 5" />
                </svg>
                {' '}
                <span className="pill pill--good">
                  No vault authority
                </span>
              </div>
              <div className="vs__row">
                <span className="pill">
                  Q-Key request
                </span>
                {' '}
                <svg className="vs__arrow" viewBox="0 0 22 12" aria-hidden="true">
                  <path d="M1 6h19M15 1l5 5-5 5" />
                </svg>
                {' '}
                <span className="pill pill--time">
                  Drip
                </span>
                {' '}
                <svg className="vs__arrow" viewBox="0 0 22 12" aria-hidden="true">
                  <path d="M1 6h19M15 1l5 5-5 5" />
                </svg>
                {' '}
                <span className="pill">
                  Cancel, or execute
                </span>
              </div>
              <p>
                The wallet key cannot touch the vault, and even a real request waits out its Drip before anything moves.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function ForWhom() {
  return (
    <>
      <section className="aud" id="for" aria-labelledby="forTitle">
        <div className="wrap aud__in">
          <div className="aud__head">
            <h2 id="forTitle" data-rv>
              Made for people who hold.
            </h2>
            <p data-rv style={{ '--i': '1' } as CSSProperties}>
              QEEP is for assets you do not plan to touch for a long time, where one bad signature would cost more than a day of waiting ever could.
            </p>
          </div>
          <div className="aud__grid">
            <article className="aud__card aud__card--paper" data-rv style={{ '--i': '0' } as CSSProperties}>
              <svg className="aud__art" viewBox="0 0 120 72" aria-hidden="true">
                <path d="M8 60h104M20 60V30M44 60V18M68 60V38M92 60V12" />
                <circle cx="20" cy="26" r="4" />
                <circle cx="44" cy="14" r="4" />
                <circle cx="68" cy="34" r="4" />
                <circle cx="92" cy="8" r="4" />
              </svg>
              <h3>
                Long-term holders
              </h3>
              <p>
                You keep Stock Tokens and crypto on Robinhood Chain for years. What protects them has to hold up for years too.
              </p>
            </article>
            <article className="aud__card aud__card--navy" data-rv style={{ '--i': '1' } as CSSProperties}>
              <svg className="aud__art" viewBox="0 0 120 72" aria-hidden="true">
                <circle cx="34" cy="26" r="10" />
                <circle cx="86" cy="26" r="10" />
                <circle cx="60" cy="18" r="11" />
                <path d="M14 62c2-12 9-18 20-18 6 0 10 2 13 5M106 62c-2-12-9-18-20-18-6 0-10 2-13 5M38 64c2-14 10-21 22-21s20 7 22 21" />
              </svg>
              <h3>
                Small treasuries
              </h3>
              <p>
                DAOs, teams, and funds that want one more layer of protection without the overhead of running a multisig.
              </p>
            </article>
            <article className="aud__card aud__card--amber" data-rv style={{ '--i': '2' } as CSSProperties}>
              <svg className="aud__art" viewBox="0 0 120 72" aria-hidden="true">
                <path d="M60 6 92 18v18c0 14-13 25-32 32C41 61 28 50 28 36V18L60 6Z" />
                <path d="m48 37 9 9 16-18" />
              </svg>
              <h3>
                Anyone who has met a drainer
              </h3>
              <p>
                If a leaked key has cost you before, or you worry it might, a delay and a cancel button change how that story ends.
              </p>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}

export function Safeguards({ html }: { html: LandingHtml }) {
  return (
    <>
      <section className="guard" id="security" data-step="0" aria-labelledby="secTitle">
        <div className="wrap guard__in">
          <div className="guard__stage" aria-hidden="true">
            <div className="gbox" id="gbox" data-anchor="guard">
              <svg viewBox="-180 -252 450 450">
                <g className="g-layer g-keys" id="gKeys" dangerouslySetInnerHTML={{ __html: html.keys }} />
                <g className="g-layer g-time">
                  <path className="g-track" d="M53.2-163.6A172 172 0 0 1 86 149" />
                  <path className="g-run" d="M53.2-163.6A172 172 0 0 1 168.2-35.8" />
                  <path className="g-ext" pathLength="100" d="M168.2-35.8A172 172 0 0 1 159.5 64.4" />
                  <path className="g-limit" d="M182.9-38.9A187 187 0 0 1 120.2 143.3" />
                  <circle className="g-old" cx="168.2" cy="-35.8" r="9" />
                  <circle className="g-new" cx="159.5" cy="64.4" r="9.5" />
                  <text className="g-txt" x="74" y="-180">
                    Requested
                  </text>
                  <text className="g-txt" x="190" y="-42">
                    Original
                    <tspan x="190" dy="16">
                      ready time
                    </tspan>
                  </text>
                  <text className="g-txt" x="182" y="66">
                    <tspan className="b">
                      New ready time
                    </tspan>
                    <tspan x="182" dy="16">
                      8 hours later
                    </tspan>
                  </text>
                  <text className="g-txt" x="134" y="164">
                    Extension limit
                  </text>
                </g>
                <g className="g-layer g-spill">
                  <g className="g-chip" style={{ '--j': '0' } as CSSProperties}>
                    <rect x="136" y="-150" width="58" height="32" rx="9" />
                    <text x="149" y="-129">
                      ETH
                    </text>
                  </g>
                  <g className="g-chip" style={{ '--j': '1' } as CSSProperties}>
                    <rect x="136" y="-108" width="80" height="32" rx="9" />
                    <text x="149" y="-87">
                      Tokens
                    </text>
                  </g>
                  <g className="g-chip" style={{ '--j': '2' } as CSSProperties}>
                    <rect x="136" y="-66" width="116" height="32" rx="9" />
                    <text x="149" y="-45">
                      Stock tokens
                    </text>
                  </g>
                  <path className="g-flow" pathLength="100" d="M194-134H264M216-92H264M252-50H264M264-134V52M255 44l9 10 9-10" />
                  <g className="g-plate">
                    <rect x="136" y="62" width="142" height="58" rx="12" />
                    <text x="151" y="87">
                      Backup address
                    </text>
                    <text className="s" x="151" y="106">
                      Set at setup
                    </text>
                  </g>
                </g>
              </svg>
            </div>
          </div>
          <div className="guard__steps">
            <div className="guard__title">
              <h2 id="secTitle" data-rv>
                Three safeguards for three moments.
              </h2>
              <p data-rv style={{ '--i': '1' } as CSSProperties}>
                QEEP is designed for post-quantum vault authorization. Sensitive actions are approved with one-time, hash-based signatures instead of your regular wallet key.
              </p>
            </div>
            <article className="gstep is-on" data-gstep="0">
              <p className="gstep__when">
                When you approve a sensitive action
              </p>
              <h3>
                Q-Key
              </h3>
              <p className="gstep__body">
                Your Q-Key is a set of 1,024 one-time signing keys. Each withdrawal, cancellation, or Spill uses one of them, and the vault refuses any key that has been used before.
              </p>
              <p className="gstep__fact">
                One key signs one action, then it is retired.
              </p>
              <figure aria-hidden="true">
                <div className="keys">
                  <i className="is-used" />
                  <i className="is-used" />
                  <i className="is-used" />
                  <i className="is-used" />
                  <i className="is-used" />
                  <i className="is-used" />
                  <i className="is-used" />
                  <i className="is-now" />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </figure>
            </article>
            <article className="gstep" data-gstep="1">
              <p className="gstep__when">
                When a withdrawal looks wrong
              </p>
              <h3>
                Timekeeper
              </h3>
              <p className="gstep__body">
                A watcher you choose can push the execution time later, within a fixed limit. A Timekeeper cannot move funds, change the destination, or cancel.
              </p>
              <p className="gstep__fact">
                One extension per request. Removing a Timekeeper also waits out the maximum delay.
              </p>
              <figure aria-hidden="true">
                <div className="shift">
                  <span className="shift__line" />
                  <span className="shift__lim" />
                  <span className="shift__arrow" />
                  {' '}
                  <span className="shift__pt shift__pt--start" />
                  <span className="shift__pt shift__pt--old" />
                  <span className="shift__pt shift__pt--new" />
                  {' '}
                  <span className="shift__lab shift__lab--start">
                    <b>
                      Requested
                    </b>
                  </span>
                  {' '}
                  <span className="shift__lab shift__lab--old">
                    Original ready time
                  </span>
                  {' '}
                  <span className="shift__lab shift__lab--new">
                    <b>
                      New ready time
                    </b>
                    8 hours later
                  </span>
                  {' '}
                  <span className="shift__lab shift__lab--lim">
                    Extension limit
                  </span>
                </div>
              </figure>
            </article>
            <article className="gstep" data-gstep="2">
              <p className="gstep__when">
                When you need everything out
              </p>
              <h3>
                Spill
              </h3>
              <p className="gstep__body">
                One Q-Key authorization sends every supported asset to the backup address you set in advance. The destination is decided before the emergency, not during it.
              </p>
              <p className="gstep__fact">
                One destination, chosen at setup. Changing it takes the maximum delay.
              </p>
              <figure aria-hidden="true">
                <div className="flowfig">
                  <div className="flowfig__chips">
                    <span className="flowfig__chip">
                      ETH
                    </span>
                    <span className="flowfig__chip">
                      Tokens
                    </span>
                    <span className="flowfig__chip">
                      Stock tokens
                    </span>
                  </div>
                  <svg viewBox="0 0 120 118" preserveAspectRatio="none">
                    <path d="M2 17C60 17 50 59 110 59M2 59h108M2 101c58 0 48-42 108-42M102 51l9 8-9 8" vectorEffect="non-scaling-stroke" />
                  </svg>
                  <div className="flowfig__dest">
                    <b>
                      Backup address
                    </b>
                    Set at setup
                  </div>
                </div>
              </figure>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}

export function Walkthrough({ html }: { html: LandingHtml }) {
  return (
    <>
      <section className="walk" id="flow" aria-labelledby="flowTitle">
        <div className="wrap walk__in">
          <div className="walk__head">
            <h2 id="flowTitle" data-rv>
              From setup to Spill.
            </h2>
            <p data-rv style={{ '--i': '1' } as CSSProperties}>
              The life of a vault, shown with the same screens you get after Launch App. These are example screens: stepping through them changes nothing in your demo vault.
            </p>
          </div>
          <div className="walk__body" id="walk">
            <div className="walk__steps" id="walkTabs" role="tablist" aria-label="Vault walkthrough">
              <span className="walk__group" aria-hidden="true">
                <span className="lg">
                  Main path
                </span>
              </span>
              {' '}
              <button className="wstep is-on" type="button" role="tab" id="wtab-setup" data-wstep="setup" aria-selected="true" aria-controls="walkPanel">
                <span className="wstep__n" aria-hidden="true">
                  1
                </span>
                <span className="wstep__t">
                  <b>
                    Set up
                  </b>
                  <span>
                    Create a Q-Key on your device, then pick a default Drip, a backup address, and optional Timekeepers.
                  </span>
                </span>
              </button>
              {' '}
              <button className="wstep" type="button" role="tab" id="wtab-deposit" data-wstep="deposit" aria-selected="false" aria-controls="walkPanel" tabIndex={-1}>
                <span className="wstep__n" aria-hidden="true">
                  2
                </span>
                <span className="wstep__t">
                  <b>
                    Deposit
                  </b>
                  <span>
                    Send assets to the vault address like any other transfer. No Q-Key needed.
                  </span>
                </span>
              </button>
              {' '}
              <button className="wstep" type="button" role="tab" id="wtab-request" data-wstep="request" aria-selected="false" aria-controls="walkPanel" tabIndex={-1}>
                <span className="wstep__n" aria-hidden="true">
                  3
                </span>
                <span className="wstep__t">
                  <b>
                    Request
                  </b>
                  <span>
                    Sign the asset, destination, amount, and delay with an unused one-time key. The Drip starts.
                  </span>
                </span>
              </button>
              {' '}
              <span className="walk__group walk__group--fork" aria-hidden="true">
                <span className="lg">
                  Then one of two things happens
                </span>
                <span className="sm">
                  then
                </span>
              </span>
              {' '}
              <button className="wstep wstep--fork" type="button" role="tab" id="wtab-cancel" data-wstep="cancel" aria-selected="false" aria-controls="walkPanel" tabIndex={-1}>
                <span className="wstep__n" aria-hidden="true">
                  A
                </span>
                <span className="wstep__t">
                  <b>
                    <span className="sr-only">
                      Outcome A:
                    </span>
                    Cancel during the Drip
                  </b>
                  <span>
                    You change your mind, or something looks wrong. The request closes and nothing leaves the vault.
                  </span>
                </span>
              </button>
              {' '}
              <span className="walk__or" aria-hidden="true">
                or
              </span>
              {' '}
              <button className="wstep wstep--fork" type="button" role="tab" id="wtab-execute" data-wstep="execute" aria-selected="false" aria-controls="walkPanel" tabIndex={-1}>
                <span className="wstep__n" aria-hidden="true">
                  B
                </span>
                <span className="wstep__t">
                  <b>
                    <span className="sr-only">
                      Outcome B:
                    </span>
                    Wait, then execute
                  </b>
                  <span>
                    After the Drip, anyone can send the execute transaction. The asset, amount, and destination stay fixed.
                  </span>
                </span>
              </button>
              {' '}
              <span className="walk__group walk__group--red" aria-hidden="true">
                <span className="lg">
                  Emergency path, at any time
                </span>
                <span className="sm">
                  emergency
                </span>
              </span>
              {' '}
              <button className="wstep wstep--red" type="button" role="tab" id="wtab-spill" data-wstep="spill" aria-selected="false" aria-controls="walkPanel" tabIndex={-1}>
                <span className="wstep__n" aria-hidden="true">
                  !
                </span>
                <span className="wstep__t">
                  <b>
                    <span className="sr-only">
                      Emergency path:
                    </span>
                    Spill
                  </b>
                  <span>
                    One authorization moves every supported asset to the backup address you set in advance.
                  </span>
                </span>
              </button>
            </div>
            <div className="walk__stage">
              <div className="wframe" id="walkPanel" role="tabpanel" aria-labelledby="wtab-setup" tabIndex={0}>
                <div className="wframe__bar">
                  <span className="wframe__dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <b id="walkTitle">
                    Create demo vault
                  </b>
                  <span className="tag tag--preview">
                    Example
                  </span>
                </div>
                <div className="wframe__screen" id="walkScreen" inert aria-hidden="true" dangerouslySetInnerHTML={{ __html: html.walkScreen }} />
                <div className="wframe__foot">
                  <p id="walkNote" dangerouslySetInnerHTML={{ __html: html.walkNote }} />
                  <a className="btn btn--line btn--sm" id="walkLink" href="/demo/setup">
                    Try setup
                    <svg className="ic" aria-hidden="true">
                      <use href="#i-arrow-right" />
                    </svg>
                  </a>
                </div>
              </div>
            </div>
          </div>
          <div className="walk__live">
            <div className="pvline" id="previewFrame" aria-label="Your demo vault right now" dangerouslySetInnerHTML={{ __html: html.preview }} />
            <div className="walk__cta">
              <a className="btn btn--navy btn--lg" href="/demo/overview">
                Explore demo vault
              </a>
              {' '}
              <a className="btn btn--quiet" href="/demo/setup">
                Create a demo vault from scratch
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function Band() {
  return (
    <>
      <div className="band">
        <p className="sr-only">
          Qeep your stocks. Don’t just hold. Qeep. Time is your firewall.
        </p>
        <div className="band__run" aria-hidden="true">
          <span>
            Qeep your stocks.
          </span>
          <i />
          <span>
            Don’t just hold. Qeep.
          </span>
          <i />
          <span>
            Time is your firewall.
          </span>
          <i />
          {' '}
          <span>
            Qeep your stocks.
          </span>
          <i />
          <span>
            Don’t just hold. Qeep.
          </span>
          <i />
          <span>
            Time is your firewall.
          </span>
          <i />
        </div>
      </div>
    </>
  );
}

export function Tech() {
  return (
    <>
      <section className="tech on-navy" id="tech" data-theme="navy" aria-labelledby="techTitle">
        <div className="wrap tech__in">
          <div className="tech__head">
            <h2 id="techTitle" data-rv>
              {ENV_COPY ? ENV_COPY.tech.title : 'How the MVP is built.'}
            </h2>
            <p data-rv style={{ '--i': '1' } as CSSProperties}>
              {ENV_COPY ? ENV_COPY.tech.lede : 'The planned design, for readers who want the mechanics.'} Each withdrawal request requires a one-time Q-Key signature. A regular wallet key only pays for gas, or is not involved at all when a relayer submits.
            </p>
          </div>
          <div className="pipe" data-rv aria-label="Path of a withdrawal: your device signs, the vault verifies and queues, the Drip runs, then anyone can execute.">
            <ol className="pipe__row">
              <li className="pipe__node">
                <span className="pipe__k">
                  Your device
                </span>
                <b>
                  Q-Key
                </b>
                <p>
                  A seed becomes 1,024 one-time keys. Only their Merkle root goes on-chain.
                </p>
              </li>
              <li className="pipe__link" aria-hidden="true">
                <span>
                  signature, about 2.1 KB
                </span>
              </li>
              <li className="pipe__node pipe__node--main">
                <span className="pipe__k">
                  On Robinhood Chain
                </span>
                <b>
                  QVault
                </b>
                <p>
                  Verifies the signature and the Merkle proof, retires the key, queues the request.
                </p>
              </li>
              <li className="pipe__link" aria-hidden="true">
                <span>
                  Drip
                </span>
              </li>
              <li className="pipe__node">
                <span className="pipe__k">
                  After the delay
                </span>
                <b>
                  Execute
                </b>
                <p>
                  Anyone can send it. The asset, amount, and destination cannot change.
                </p>
              </li>
            </ol>
            <ul className="pipe__side">
              <li>
                <b>
                  Timekeeper bot
                </b>
                {' '}watches each new request and can extend the delay within its limit.
              </li>
              <li>
                <b>
                  Optional relayer
                </b>
                {' '}can submit transactions, because authority lives in the signature and not in the sender.
              </li>
            </ul>
          </div>
          <div className="tech__grid">
            <dl className="spec" data-rv>
              <div>
                <dt>
                  Signature scheme
                </dt>
                <dd>
                  WOTS+ with w = 16, over keccak256
                </dd>
              </div>
              <div>
                <dt>
                  Signature size
                </dt>
                <dd>
                  67 chains of 32 bytes, about 2.1 KB
                </dd>
              </div>
              <div>
                <dt>
                  Key tree
                </dt>
                <dd>
                  Merkle tree of height 10, 1,024 one-time keys
                </dd>
              </div>
              <div>
                <dt>
                  Key reuse
                </dt>
                <dd>
                  Each key is marked used on-chain and refused afterwards
                </dd>
              </div>
              <div>
                <dt>
                  Contracts
                </dt>
                <dd>
                  QVaultFactory, QVault, WotsVerifier, in Solidity
                </dd>
              </div>
              <div>
                <dt>
                  Off-chain
                </dt>
                <dd>
                  TypeScript SDK, web app, reference Timekeeper bot
                </dd>
              </div>
              <div>
                <dt>
                  Network
                </dt>
                <dd>
                  Robinhood Chain, an Arbitrum Orbit chain
                </dd>
              </div>
            </dl>
            <div className="bind" data-rv style={{ '--i': '1' } as CSSProperties}>
              <h3>
                What one signature covers
              </h3>
              <p>
                Each signed message names all of these, so a signature cannot be replayed on another chain, another vault, or another action.
              </p>
              <ul className="bind__chips">
                <li>
                  Chain ID
                </li>
                <li>
                  Vault address
                </li>
                <li>
                  Nonce
                </li>
                <li>
                  Action
                </li>
                <li>
                  Asset
                </li>
                <li>
                  Destination
                </li>
                <li>
                  Amount
                </li>
                <li>
                  Drip
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function Honest() {
  return (
    <>
      <section className="isnt" id="honest" aria-label="What QEEP is and is not">
        <div className="wrap isnt__in">
          <div className="isnt__yes">
            <h2 data-rv>
              QEEP is
            </h2>
            <ul>
              <li data-rv style={{ '--i': '0' } as CSSProperties}>
                <b>
                  A personal vault contract
                </b>
                {' '}for ETH, ERC-20 tokens, and Stock Tokens on Robinhood Chain.
              </li>
              <li data-rv style={{ '--i': '1' } as CSSProperties}>
                <b>
                  Hash-based authorization
                </b>
                , designed for post-quantum vault authorization.
              </li>
              <li data-rv style={{ '--i': '2' } as CSSProperties}>
                <b>
                  A delay you set
                </b>
                {' '}on every withdrawal, with time to cancel.
              </li>
              <li data-rv style={{ '--i': '3' } as CSSProperties}>
                <b>
                  Something you can try now
                </b>
                , in the demo vault on this page.
              </li>
            </ul>
          </div>
          <div className="isnt__no">
            <h2 data-rv>
              QEEP is not
            </h2>
            <ul>
              <li data-rv style={{ '--i': '0' } as CSSProperties}>
                <b>
                  A token
                </b>
                , a yield product, or an investment.
              </li>
              <li data-rv style={{ '--i': '1' } as CSSProperties}>
                <b>
                  A claim about the chain.
                </b>
                {' '}The consensus, sequencer, and bridge of Robinhood Chain are outside QEEP’s control.
              </li>
              <li data-rv style={{ '--i': '2' } as CSSProperties}>
                <b>
                  A guarantee.
                </b>
                {' '}No vault is beyond attack, which is why there is a delay and a Spill.
              </li>
              <li data-rv style={{ '--i': '3' } as CSSProperties}>
                <b>
                  Affiliated with Robinhood.
                </b>
                {' '}“Built on” describes the network, nothing more.
              </li>
              <li data-rv style={{ '--i': '4' } as CSSProperties}>
                <b>
                  {ENV_COPY ? ENV_COPY.notReleased.b : 'Released.'}
                </b>
                {' '}{ENV_COPY ? ENV_COPY.notReleased.text : 'This is a design prototype, and nothing on this page holds or moves a real asset.'}
              </li>
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}

export function Roadmap() {
  return (
    <>
      <section className="road" id="roadmap" aria-labelledby="roadTitle">
        <div className="wrap road__in">
          <div className="road__head">
            <h2 id="roadTitle" data-rv>
              Where this is going.
            </h2>
            <p data-rv style={{ '--i': '1' } as CSSProperties}>
              {ENV_COPY ? ENV_COPY.roadmapLede : 'This page is a design prototype. The build is planned in three milestones, and the last one is a beta on Robinhood Chain.'}
            </p>
          </div>
          <ol className="road__list">
            <li className={'road__item' + (ENV_COPY ? '' : ' is-now')} data-rv style={{ '--i': '0' } as CSSProperties}>
              <span className="road__tag">
                {ENV_COPY ? 'Done' : 'Now'}
              </span>
              <h3>
                Design prototype
              </h3>
              <p>
                The landing page and demo vault you are looking at, with fictional data.
              </p>
            </li>
            <li className="road__item" data-rv style={{ '--i': '1' } as CSSProperties}>
              <span className="road__tag">
                {ENV_COPY?.roadmapNow === 3 ? 'Done' : 'M1'}
              </span>
              <h3>
                Core contracts
              </h3>
              <p>
                Vault, factory, and the WOTS+ verifier, with gas benchmarks and a testnet deployment.
              </p>
            </li>
            <li className={'road__item' + (ENV_COPY?.roadmapNow === 2 ? ' is-now' : '')} data-rv style={{ '--i': '2' } as CSSProperties}>
              <span className="road__tag">
                {ENV_COPY ? (ENV_COPY.roadmapNow === 2 ? 'Now' : 'Done') : 'M2'}
              </span>
              <h3>
                Tools and app
              </h3>
              <p>
                TypeScript SDK, the web app, and a reference Timekeeper bot.
              </p>
            </li>
            <li className={'road__item' + (ENV_COPY?.roadmapNow === 3 ? ' is-now' : '')} data-rv style={{ '--i': '3' } as CSSProperties}>
              <span className="road__tag">
                {ENV_COPY?.roadmapNow === 3 ? 'Now' : 'M3'}
              </span>
              <h3>
                Launch of the mainnet beta
              </h3>
              <p>
                {ENV_COPY ? ENV_COPY.roadmapBeta : 'QEEP on Robinhood Chain, with a cap on the ETH in each vault. Start with a small amount.'}
              </p>
            </li>
          </ol>
        </div>
      </section>
    </>
  );
}

export function Faq() {
  return (
    <>
      <section className="wrap faq" id="faq" aria-labelledby="faqTitle">
        <h2 id="faqTitle" data-rv>
          Before you ask
        </h2>
        <div data-rv style={{ '--i': '1' } as CSSProperties}>
          <details>
            <summary>
              Can a leaked regular wallet key authorize a vault withdrawal?
            </summary>
            <p>
              No. A withdrawal request must carry a one-time Q-Key signature. A regular wallet key can pay for gas, but it has no authority over the vault, so a leaked seed phrase alone is not enough to request a withdrawal.
            </p>
          </details>
          <details>
            <summary>
              Can my Timekeeper move funds?
            </summary>
            <p>
              No. A Timekeeper can only extend the delay on a pending withdrawal, and only within a fixed limit. It cannot move funds, change where they go, or cancel a request.
            </p>
          </details>
          <details>
            <summary>
              Does the money leave automatically when the timer ends?
            </summary>
            <p>
              No. When the Drip ends, the request becomes ready to execute. Funds move only when someone sends the separate execute transaction. Anyone can send it, but the asset, amount, and destination were fixed when you authorized the request.
            </p>
          </details>
        </div>
      </section>
    </>
  );
}

export function Outro({ launchHref }: { launchHref: string }) {
  return (
    <>
      <section className="outro arc-top on-navy" id="outro" data-theme="navy" aria-labelledby="outroTitle">
        <div className="wrap outro__in">
          <h2 className="outro__big" id="outroTitle" data-rv>
            <span className="outro__q" data-anchor="outro">
              <span className="sr-only">
                Q
              </span>
              <svg className="outro__fb" viewBox="-125 -178 250 300" aria-hidden="true">
                <use href="#qlock" x="-125" y="-178" width="250" height="300" />
              </svg>
            </span>
            <span>
              eep it.
            </span>
          </h2>
          <div className="outro__row">
            <p className="outro__sub" data-rv style={{ '--i': '1' } as CSSProperties}>
              Even from quantum.
            </p>
            <div className="outro__cta" data-rv style={{ '--i': '2' } as CSSProperties}>
              <a className="btn btn--amber btn--lg" href={launchHref}>
                Launch App
              </a>
              {' '}
              <button className="btn btn--line btn--lg" type="button" data-action="landing-start" data-from="hero">
                Try the withdrawal demo
              </button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function Footer({ html }: { html: LandingHtml }) {
  return (
    <>
      <footer className="site-footer on-navy" data-theme="navy">
        <div className="wrap footer__grid">
          <div className="footer__brand">
            <a className="wordmark" href="#top" aria-label="QEEP, back to top">
              <svg className="wordmark__glyph" viewBox="0 0 32 38" aria-hidden="true">
                <path d="M9.4 15.5v-5a6.6 6.6 0 0 1 13.2 0v5" fill="none" stroke="currentColor" strokeWidth="4.2" />
                <circle cx="16" cy="24.4" r="9" fill="none" stroke="currentColor" strokeWidth="6.4" />
                <path d="m18.8 26.8 6.2 7" stroke="#F4B544" strokeWidth="5.4" strokeLinecap="round" />
              </svg>
              <span>
                QEEP
              </span>
            </a>
            <p>
              A personal vault with hash-based authorization and a withdrawal delay you control.
            </p>
          </div>
          <nav className="footer__col" aria-label="Website">
            <h3>
              Website
            </h3>
            <a href="#drip">
              How it works
            </a>
            {' '}
            <a href="#roles">
              Who can do what
            </a>
            {' '}
            <a href="#security">
              Security
            </a>
            {' '}
            <a href="#flow">
              From setup to Spill
            </a>
            {' '}
            <a href="#faq">
              Questions
            </a>
          </nav>
          <nav className="footer__col" aria-label="Demo vault">
            <h3>
              Demo vault
            </h3>
            <a href="/demo/overview">
              Overview
            </a>
            {' '}
            <a href="/demo/deposit">
              Deposit
            </a>
            {' '}
            <a href="/demo/withdrawals">
              Withdrawals
            </a>
            {' '}
            <a href="/demo/security">
              Security
            </a>
            {' '}
            <a href="/demo/setup">
              Create demo vault
            </a>
          </nav>
          <div className="footer__col footer__follow">
            <h3>
              Follow
            </h3>
            {/* Social slot. Set SOCIAL.x in the script (search for "const SOCIAL") to the account URL and this placeholder becomes a live link that opens in a new tab. */}
            <div id="socialSlot" dangerouslySetInnerHTML={{ __html: html.social }} />
            <p>
              Product updates and demo videos will be posted there.
            </p>
          </div>
        </div>
        <div className="wrap footer__base">
          <p>
            {ENV_COPY ? ENV_COPY.footer : 'QEEP design prototype, 2026. Fictional data, no wallet connection, no real transactions. Built on Robinhood Chain. QEEP is not affiliated with Robinhood.'}
          </p>
          <div className="footer__ctl">
            <button type="button" id="motionToggle" data-action="motion-toggle" aria-pressed="false">
              Pause motion
            </button>
            {' '}
            <a href="#top">
              Back to top
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
