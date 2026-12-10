'use client';

import { useEffect } from 'react';

/* Registers the shell-only service worker in production builds (AC-35). */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      /* The site works without a service worker. */
    });
  }, []);
  return null;
}
