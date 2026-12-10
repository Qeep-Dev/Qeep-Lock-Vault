'use client';

import { useEffect } from 'react';
import { startMascot } from '@/demo/mascot3d';
import { start } from '@/demo/runtime';

/** Starts the prototype runtime once the landing and demo markup has hydrated. */
export function QeepRuntime() {
  useEffect(() => {
    if (start()) startMascot();
  }, []);
  return null;
}
