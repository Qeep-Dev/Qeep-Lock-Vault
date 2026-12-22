import type { MetadataRoute } from 'next';
import { QEEP_ENV } from '@/config/env';

/* PWA manifest (DESIGN_SYSTEM.md section 14). Demo builds start in the demo vault, others at /app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'QEEP',
    short_name: 'QEEP',
    description: 'A personal vault with hash-based authorization and a withdrawal delay you control.',
    id: '/',
    start_url: QEEP_ENV === 'demo' ? '/demo/overview' : '/app',
    scope: '/',
    display: 'standalone',
    // Shown behind the icon while the system starts the app: the color of the launch screen that follows.
    background_color: QEEP_ENV === 'demo' ? '#F0EBDF' : '#101D32',
    theme_color: '#F0EBDF',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
