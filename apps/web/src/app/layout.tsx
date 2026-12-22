import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Sprite } from '@/components/qeep/Sprite';
import { ServiceWorker } from '@/components/site/ServiceWorker';
import { INDEXABLE, METADATA_BASE, SITE_DESCRIPTION, SITE_TITLE } from '@/config/env';
import '@/styles/qeep.css';
import '@/styles/routes.css';

/* Self-hosted variable fonts from npm (DR-03). The CSS tokens --display and --sans read these variables. */
const bricolage = localFont({
  src: '../../node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2',
  weight: '200 800',
  display: 'swap',
  variable: '--font-bricolage',
});
const dmSans = localFont({
  src: '../../node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
  weight: '100 1000',
  display: 'swap',
  variable: '--font-dm-sans',
});

export const metadata: Metadata = {
  metadataBase: METADATA_BASE,
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: 'QEEP',
  // Global noindex unless this is a production deployment with a confirmed domain (AC-33).
  robots: INDEXABLE ? { index: true, follow: true } : { index: false, follow: false },
  appleWebApp: { capable: true, title: 'QEEP', statusBarStyle: 'default' },
  icons: { apple: '/apple-touch-icon.png' },
  other: { 'mobile-web-app-capable': 'yes' },
  formatDetection: { telephone: false, address: false, email: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#F7F4ED',
};

/*
 * Runs before first paint, as in the prototype: the `js` class enables the motion styles, a 9-second
 * failsafe always reveals the page, and data-route lets /demo/<view> paint the app shell straight away.
 */
const BOOT_SCRIPT =
  "document.documentElement.className+=' js';" +
  "setTimeout(function(){document.documentElement.classList.add('booted','boot-failsafe')},9000);" +
  "document.documentElement.dataset.route=/^\\/demo(\\/|$)/.test(location.pathname)||/^#app(\\/|$)/.test(location.hash)?'app':'site';" +
  // Launch screen of the installed live app, once per launch (components/live/Splash.tsx).
  "try{if((matchMedia('(display-mode: standalone)').matches||navigator.standalone)&&/^\\/app(\\/|$)/.test(location.pathname)&&!sessionStorage.getItem('qeep:launched')){" +
  "sessionStorage.setItem('qeep:launched','1');document.documentElement.dataset.splash='on'}}catch(e){}";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${bricolage.variable} ${dmSans.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
      </head>
      <body data-mode="site" suppressHydrationWarning>
        <a className="skip" href="#main" id="skipLink">Skip to content</a>
        <Sprite />
        <div id="live" className="sr-only" role="status" aria-live="polite" aria-atomic="true" />
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
