'use client';

import { useEffect, useState } from 'react';
import { QLOCK_INNER } from '@/brand/qlock';

const SHOW_MS = 1400; // since the page started loading, so a slow start does not wait twice
const LEAVE_MS = 700;

/**
 * Launch screen of the installed app. The boot script in app/layout.tsx sets `data-splash` before the first paint, only
 * in standalone mode and once per launch; without it this stays hidden. The two halves open like a vault door. If the
 * app never starts, CSS removes the screen after 6 seconds.
 */
export function Splash() {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    if (!root.dataset.splash) return;
    let end: ReturnType<typeof setTimeout>;
    const t = setTimeout(
      () => {
        root.dataset.splash = 'leaving';
        document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => (m.content = '#F0EBDF'));
        end = setTimeout(() => {
          delete root.dataset.splash;
          setGone(true);
        }, LEAVE_MS);
      },
      Math.max(0, SHOW_MS - performance.now()),
    );
    return () => {
      clearTimeout(t);
      clearTimeout(end);
    };
  }, []);
  if (gone) return null;
  return (
    <div className="launch" data-testid="launch" aria-hidden="true">
      <span className="launch__door" />
      <span className="launch__door launch__door--r" />
      <div className="launch__in">
        <div className="launch__art">
          <svg className="launch__ring" viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="56" pathLength="100" />
            <circle className="launch__arc" cx="60" cy="60" r="56" pathLength="100" />
          </svg>
          <span className="launch__disc" />
          <svg className="launch__q" viewBox="-125 -178 250 300" dangerouslySetInnerHTML={{ __html: QLOCK_INNER }} />
        </div>
        <p className="launch__name">QEEP</p>
        <p className="launch__sub">Opening the vault</p>
      </div>
    </div>
  );
}
