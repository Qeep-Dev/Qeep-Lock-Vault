import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/*
 * Visual parity against the approved prototype (AC-27, EV-27). Both pages run with reduced motion,
 * WebGL disabled (SVG mascot), and a fixed clock, so differences come from the port, not from timing.
 * The prototype loads its fonts from a CDN; the port self-hosts the same font files (DR-03).
 * Threshold: DR-52 (Assumed, Product Owner to confirm): at most 1% differing pixels per page and width.
 */
const PROTO = 'file://' + path.resolve(here, '../../../qeep-v2x1.html');
const OUT = path.resolve(here, '../test-results/parity');
const WIDTHS = [390, 768, 1280, 1440];
const PAGES: { name: string; proto: string; next: string; app: boolean }[] = [
  { name: 'landing', proto: PROTO, next: '/', app: false },
  ...['overview', 'deposit', 'withdrawals', 'security', 'setup'].map((v) => ({ name: 'demo-' + v, proto: PROTO + '#app/' + v, next: '/demo/' + v, app: true })),
];
// The approved HTML is kept locally and is not committed; without it there is nothing to compare.
test.skip(!fs.existsSync(PROTO.replace('file://', '')), 'qeep-v2x1.html is not present in this checkout');

const MAX_RATIO = Number(process.env.PARITY_MAX_RATIO || 0.01);
const results: Record<string, unknown>[] = [];

async function prepare(page: Page, url: string, app: boolean) {
  await page.addInitScript(() => {
    // @ts-expect-error deterministic SVG fallback for both pages
    delete window.WebGL2RenderingContext;
  });
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00Z'));
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  if (app) await page.locator('#viewTitle').waitFor();
  else await page.waitForFunction(() => document.documentElement.classList.contains('booted') && !document.getElementById('boot'));
  await page.waitForTimeout(app ? 900 : 600);   // app splash and view-in finish
}

function compare(a: Buffer, b: Buffer, diffPath: string) {
  const A = PNG.sync.read(a), B = PNG.sync.read(b);
  const w = Math.min(A.width, B.width), h = Math.min(A.height, B.height);
  const crop = (img: PNG) => { const o = new PNG({ width: w, height: h }); PNG.bitblt(img, o, 0, 0, w, h, 0, 0); return o; };
  const a2 = crop(A), b2 = crop(B), d = new PNG({ width: w, height: h });
  const n = pixelmatch(a2.data, b2.data, d.data, w, h, { threshold: 0.1 });
  fs.writeFileSync(diffPath, PNG.sync.write(d));
  return { ratio: +(n / (w * h)).toFixed(5), protoHeight: A.height, nextHeight: B.height };
}

test.afterAll(() => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'parity.json'), JSON.stringify(results, null, 2));
});

for (const p of PAGES) {
  for (const width of WIDTHS) {
    test(`${p.name} @ ${width}`, async ({ browser }) => {
      fs.mkdirSync(OUT, { recursive: true });
      const shots: Buffer[] = [];
      for (const url of [p.proto, p.next]) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        await prepare(page, url, p.app);
        shots.push(await page.screenshot({ fullPage: !p.app || width < 861, animations: 'disabled' }));
        await ctx.close();
      }
      const base = path.join(OUT, `${p.name}-${width}`);
      fs.writeFileSync(base + '-proto.png', shots[0]);
      fs.writeFileSync(base + '-next.png', shots[1]);
      const r = compare(shots[0], shots[1], base + '-diff.png');
      results.push({ page: p.name, width, ...r });
      expect(r.nextHeight).toBe(r.protoHeight);
      expect(r.ratio).toBeLessThanOrEqual(MAX_RATIO);
    });
  }
}
