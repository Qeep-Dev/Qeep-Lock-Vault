/*
 * Renders the PWA icons from the prototype's padlock-Q mascot (DESIGN_SYSTEM.md section 14).
 * Run: node scripts/make-icons.mjs   (needs `pnpm exec playwright install chromium`)
 */
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = (f) => path.join(here, '..', 'public', f);
const QLOCK = '<path d="M-44-74v-33a44 44 0 0 1 88 0v33" fill="none" stroke="#15243B" stroke-width="27"/><circle r="66.5" fill="none" stroke="#15243B" stroke-width="67"/><g transform="translate(47.6 55.7) rotate(49.3)"><rect x="-40" y="-15" width="80" height="30" rx="10" fill="#F4B544"/></g><ellipse cx="-20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA"/><ellipse cx="20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA"/><ellipse cx="-19" cy="-60" rx="4.5" ry="5.6" fill="#101D32"/><ellipse cx="21" cy="-60" rx="4.5" ry="5.6" fill="#101D32"/>';

// scale: share of the icon the mascot fills. Maskable icons keep the mascot inside the 80% safe zone.
const icon = (size, scale) => `<!doctype html><html><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-150 -190 300 300"><rect x="-150" y="-190" width="300" height="300" fill="#F0EBDF"/><g transform="translate(0 -10) scale(${scale})">${QLOCK}</g></svg></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, scale] of [['icon-192.png', 192, 0.82], ['icon-512.png', 512, 0.82], ['icon-maskable-512.png', 512, 0.62], ['apple-touch-icon.png', 180, 0.78]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(icon(size, scale));
  await page.screenshot({ path: out(file), clip: { x: 0, y: 0, width: size, height: size } });
  console.log('wrote public/' + file);
}
await browser.close();
