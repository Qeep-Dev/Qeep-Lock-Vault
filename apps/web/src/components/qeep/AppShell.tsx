/*
 * Ported from qeep-v2x1.html (lines 1657-1708) by a one-time HTML-to-JSX conversion.
 * Copy, structure, ids, and classes are kept identical to the approved prototype;
 * the runtime in src/demo/runtime.js drives them exactly as the prototype script did.
 */
export function AppShell() {
  return (
    <>
      <div id="app" className="app" hidden>
        {/* Short splash when the app opens. Purely cosmetic here; it is where a PWA launch screen would go. */}
        <div className="appboot" id="appBoot" hidden aria-hidden="true">
          <div className="appboot__in">
            <svg viewBox="-125 -178 250 300">
              <use href="#qlock" x="-125" y="-178" width="250" height="300" />
            </svg>
            <p>
              Opening demo vault
            </p>
            <span className="appboot__bar">
              <i />
            </span>
          </div>
        </div>
        <aside className="side" aria-label="Vault navigation">
          <a className="wordmark" href="/" aria-label="QEEP, back to website">
            <svg className="wordmark__glyph" viewBox="0 0 32 38" aria-hidden="true">
              <path d="M9.4 15.5v-5a6.6 6.6 0 0 1 13.2 0v5" fill="none" stroke="currentColor" strokeWidth="4.2" />
              <circle cx="16" cy="24.4" r="9" fill="none" stroke="currentColor" strokeWidth="6.4" />
              <path d="m18.8 26.8 6.2 7" stroke="#F4B544" strokeWidth="5.4" strokeLinecap="round" />
            </svg>
            {' '}
            <span>
              QEEP
            </span>
          </a>
          <div className="vaultchip" id="vaultChip" />
          <nav className="side__nav" aria-label="App">
            <a className="navlink" href="/demo/overview" data-nav="overview">
              <svg className="ic" aria-hidden="true">
                <use href="#i-vault" />
              </svg>
              Overview
            </a>
            {' '}
            <a className="navlink" href="/demo/deposit" data-nav="deposit">
              <svg className="ic" aria-hidden="true">
                <use href="#i-in" />
              </svg>
              Deposit
            </a>
            {' '}
            <a className="navlink" href="/demo/withdrawals" data-nav="withdrawals">
              <svg className="ic" aria-hidden="true">
                <use href="#i-out" />
              </svg>
              Withdrawals
              <span className="nbadge" data-badge-for="withdrawals" hidden />
            </a>
            {' '}
            <a className="navlink" href="/demo/security" data-nav="security">
              <svg className="ic" aria-hidden="true">
                <use href="#i-shield" />
              </svg>
              Security
              <span className="nbadge" data-badge-for="security" hidden />
            </a>
          </nav>
          <div className="side__foot">
            <a className="sidelink" href="/demo/setup" data-nav="setup">
              <svg className="ic" aria-hidden="true">
                <use href="#i-new" />
              </svg>
              Create demo vault
            </a>
            {' '}
            <button className="sidelink" type="button" data-action="reset-demo">
              <svg className="ic" aria-hidden="true">
                <use href="#i-reset" />
              </svg>
              Reset demo
            </button>
            {' '}
            <a className="sidelink" href="/">
              <svg className="ic" aria-hidden="true">
                <use href="#i-arrow-left" />
              </svg>
              Back to website
            </a>
          </div>
        </aside>
        <header className="apptop">
          <a className="back" href="/">
            <svg className="ic" aria-hidden="true">
              <use href="#i-arrow-left" />
            </svg>
            Back to website
          </a>
          {' '}
          <span className="apptop__ctx">
            <b>
              Demo vault
            </b>
            <span className="num" id="apptopVault" />
          </span>
        </header>
        <main className="appmain" id="appMain" tabIndex={-1}>
          <div className="view" id="appView" data-region />
          <div className="democtl" aria-label="Demo controls">
            <a className="sidelink" href="/demo/setup">
              <svg className="ic" aria-hidden="true">
                <use href="#i-new" />
              </svg>
              Create demo vault
            </a>
            {' '}
            <button className="sidelink" type="button" data-action="reset-demo">
              <svg className="ic" aria-hidden="true">
                <use href="#i-reset" />
              </svg>
              Reset demo
            </button>
            {' '}
            <a className="sidelink" href="/">
              <svg className="ic" aria-hidden="true">
                <use href="#i-arrow-left" />
              </svg>
              Back to website
            </a>
          </div>
        </main>
        {/* Notifications for app actions. Newest on top, at most three. */}
        <div className="toasts" id="toasts" role="region" aria-label="Notifications" aria-live="polite" />
        <nav className="tabbar" aria-label="App">
          <a className="tab" href="/demo/overview" data-nav="overview">
            <svg className="ic" aria-hidden="true">
              <use href="#i-vault" />
            </svg>
            Overview
          </a>
          {' '}
          <a className="tab" href="/demo/deposit" data-nav="deposit">
            <svg className="ic" aria-hidden="true">
              <use href="#i-in" />
            </svg>
            Deposit
          </a>
          {' '}
          <a className="tab" href="/demo/withdrawals" data-nav="withdrawals">
            <svg className="ic" aria-hidden="true">
              <use href="#i-out" />
            </svg>
            Withdrawals
            <span className="nbadge" data-badge-for="withdrawals" hidden />
          </a>
          {' '}
          <a className="tab" href="/demo/security" data-nav="security">
            <svg className="ic" aria-hidden="true">
              <use href="#i-shield" />
            </svg>
            Security
            <span className="nbadge" data-badge-for="security" hidden />
          </a>
        </nav>
      </div>
    </>
  );
}
