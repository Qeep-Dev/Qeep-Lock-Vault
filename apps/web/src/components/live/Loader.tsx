import { QLOCK_INNER } from '@/brand/qlock';

/**
 * Loading state with the QEEP mascot inside a Drip ring. Without `pct` the amber arc circles; with it, the arc fills.
 * `page` centers it in the content area, `card` sits inside a card. The mascot itself is never altered, only moved as a
 * whole, and it stands still with reduced motion (DESIGN_SYSTEM.md section 9).
 */
export function Loader({ title, sub, pct, size = 'page' }: { title: string; sub?: string; pct?: number; size?: 'page' | 'card' }) {
  const known = pct !== undefined;
  return (
    <div className={`qload qload--${size}`} role="status" aria-live="polite" data-testid="loader">
      <div className="qload__art" aria-hidden="true">
        <svg className={'qload__ring' + (known ? '' : ' is-spinning')} viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="55" pathLength="100" />
          <circle className="qload__arc" cx="60" cy="60" r="55" pathLength="100" strokeDasharray={`${known ? Math.max(1, Math.min(100, pct)) : 26} 100`} />
        </svg>
        <span className="qload__disc" />
        <svg className="qload__q" viewBox="-125 -178 250 300" dangerouslySetInnerHTML={{ __html: QLOCK_INNER }} />
        <span className="qload__shadow" />
      </div>
      <p className="qload__t">{title}</p>
      {sub && <p className="qload__s">{sub}</p>}
    </div>
  );
}
