/*
 * Frame for pages outside the landing and the demo vault (/app, /how-it-works, /offline).
 * Links into / and /demo/* are plain anchors on purpose: they load the shared landing/demo document.
 */
export function Wordmark({ label = 'QEEP, back to website' }: { label?: string }) {
  return (
    <a className="wordmark" href="/" aria-label={label}>
      <svg className="wordmark__glyph" viewBox="0 0 32 38" aria-hidden="true">
        <path d="M9.4 15.5v-5a6.6 6.6 0 0 1 13.2 0v5" fill="none" stroke="currentColor" strokeWidth="4.2" />
        <circle cx="16" cy="24.4" r="9" fill="none" stroke="currentColor" strokeWidth="6.4" />
        <path d="m18.8 26.8 6.2 7" stroke="#F4B544" strokeWidth="5.4" strokeLinecap="round" />
      </svg>
      <span>QEEP</span>
    </a>
  );
}

export function PageFrame({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="page">
      <header className="page__top">
        <Wordmark />
        {action ?? (
          <a className="btn btn--line btn--sm" href="/demo/overview">
            Open the demo vault
          </a>
        )}
      </header>
      <main id="main" tabIndex={-1} className="page__main">
        {children}
      </main>
      <footer className="page__foot">
        <p>Built on Robinhood Chain. QEEP is not affiliated with Robinhood.</p>
      </footer>
    </div>
  );
}
