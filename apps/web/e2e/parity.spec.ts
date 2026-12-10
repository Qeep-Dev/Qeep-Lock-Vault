import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/*
 * Visual parity against the approved prototype (AC-27, EV-27, DR-52).
 * - Each snapshot (page x viewport) must stay at or below 1% differing pixels. Results are never averaged.
 * - Critical UI is checked separately: CTAs, navigation, form controls, and timer layout must be visible
 *   in the same state and sit within 2 px of the prototype's position and size.
 * Both pages run with reduced motion, WebGL disabled (SVG mascot), and a fixed clock. Reduced motion
 * lights every word of the #why statement, so the DR-53 contrast change does not show here; the unlit
 * state is checked in contrast.spec.ts and documented as an intentional difference.
 * The approved HTML is kept locally and is not committed. Without it every snapshot is reported as skipped.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const PROTO_FILE = process.env.PARITY_REFERENCE || path.resolve(here, '../../../qeep-v2x1.html');
const PROTO = 'file://' + PROTO_FILE;
const HAVE_REF = fs.existsSync(PROTO_FILE);
const OUT = path.resolve(here, '../test-results/parity');
const MAX_RATIO = Number(process.env.PARITY_MAX_RATIO || 0.01);
const MAX_SHIFT = 2;
const WIDTHS = [390, 768, 1280, 1440];

const NAV = ['.side__nav', '.tabbar', '#launchApp', '.site-nav'];
interface Snap { name: string; proto: string; next: string; app: boolean; critical: string[]; active?: boolean }
const SNAPS: Snap[] = [
  { name: 'landing', proto: PROTO, next: '/', app: false, critical: ['#launchApp', '.site-nav', '#heroCta', '.hero__cta a', '#heroCard', '#hc-start', '#dripPanel .panel__cd', '#dp-start'] },
  { name: 'demo-overview', proto: PROTO + '#app/overview', next: '/demo/overview', app: true, critical: [...NAV, '#viewTitle', '#b-ov-req', '#b-ov-dep'] },
  { name: 'demo-deposit', proto: PROTO + '#app/deposit', next: '/demo/deposit', app: true, critical: [...NAV, '#viewTitle', '#b-copy', '#d-amount', '#b-dep', '.chips'] },
  { name: 'demo-withdrawals', proto: PROTO + '#app/withdrawals', next: '/demo/withdrawals', app: true, critical: [...NAV, '#viewTitle', '#w-amount', '#b-wmax', '#b-wsub', '#w-drip-24h'] },
  { name: 'demo-security', proto: PROTO + '#app/security', next: '/demo/security', app: true, critical: [...NAV, '#viewTitle', '#s-tk', '#b-tkadd', '#b-spill'] },
  { name: 'demo-setup', proto: PROTO + '#app/setup', next: '/demo/setup', app: true, critical: [...NAV, '#viewTitle', '.steps', '#b-sgen', '#b-snext'] },
  // An open request, to compare countdown and timer layout (ring, cells, role buttons).
  { name: 'demo-withdrawals-active', proto: PROTO + '#app/withdrawals', next: '/demo/withdrawals', app: true, active: true,
    critical: [...NAV, '#req-W-02 .req__cd', '#req-W-02 .ring', '#b-cq-W-02', '#b-tk-W-02', '#b-ex-W-02', '#vaultChip'] },
];

interface Box { visible: boolean; x: number; y: number; w: number; h: number }
const results: Record<string, unknown>[] = [];

async function prepare(page: Page, s: Snap, url: string) {
  await page.addInitScript(() => {
    // @ts-expect-error deterministic SVG fallback for both pages
    delete window.WebGL2RenderingContext;
  });
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00Z'));
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  if (s.app) await page.locator('#viewTitle').waitFor();
  else await page.waitForFunction(() => document.documentElement.classList.contains('booted') && !document.getElementById('boot'));
  if (s.active) {
    await page.evaluate(() => {
      const Q = (window as unknown as { QEEP: { actions: { requestWithdrawal: (o: object) => unknown }; commit: () => void } }).QEEP;
      Q.actions.requestWithdrawal({ asset: 'ETH', amount: 50, to: '0x7a3F' + 'a'.repeat(32) + 'c21E', dripId: '24h' });
      Q.commit();
    });
  }
  await page.waitForTimeout(s.app ? 900 : 600);
}

async function boxes(page: Page, sels: string[]): Promise<Record<string, Box>> {
  return page.evaluate((list) => Object.fromEntries(list.map((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return [sel, { visible: false, x: 0, y: 0, w: 0, h: 0 }];
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const visible = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && el.closest('[hidden]') === null;
    return [sel, { visible, x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }];
  })), sels);
}

function compare(a: Buffer, b: Buffer, diffPath: string) {
  const A = PNG.sync.read(a), B = PNG.sync.read(b);
  const w = Math.min(A.width, B.width), h = Math.min(A.height, B.height);
  const crop = (img: PNG) => { const o = new PNG({ width: w, height: h }); PNG.bitblt(img, o, 0, 0, w, h, 0, 0); return o; };
  const a2 = crop(A), b2 = crop(B), d = new PNG({ width: w, height: h });
  const n = pixelmatch(a2.data, b2.data, d.data, w, h, { threshold: 0.1 });
  fs.writeFileSync(diffPath, PNG.sync.write(d));
  return { diffPixels: n, totalPixels: w * h, ratio: n / (w * h), protoHeight: A.height, nextHeight: B.height };
}

test.afterAll(() => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'parity.json'), JSON.stringify(results, null, 2));
});

for (const s of SNAPS) {
  for (const width of WIDTHS) {
    test(`${s.name} @ ${width}`, async ({ browser }) => {
      if (!HAVE_REF) {
        results.push({ snapshot: s.name, width, status: 'skipped', reason: 'qeep-v2x1.html is not present in this checkout' });
        test.skip(true, 'qeep-v2x1.html is not present in this checkout');
      }
      fs.mkdirSync(OUT, { recursive: true });
      const shots: Buffer[] = [], ui: Record<string, Box>[] = [];
      for (const url of [s.proto, s.next]) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        await prepare(page, s, url);
        ui.push(await boxes(page, s.critical));
        shots.push(await page.screenshot({ fullPage: !s.app || width < 861, animations: 'disabled' }));
        await ctx.close();
      }
      const base = path.join(OUT, `${s.name}-${width}`);
      fs.writeFileSync(base + '-proto.png', shots[0]);
      fs.writeFileSync(base + '-next.png', shots[1]);
      const px = compare(shots[0], shots[1], base + '-diff.png');
      const critical = s.critical.map((sel) => {
        const p = ui[0][sel], n = ui[1][sel];
        const shift = Math.max(Math.abs(p.x - n.x), Math.abs(p.y - n.y), Math.abs(p.w - n.w), Math.abs(p.h - n.h));
        return { sel, visible: n.visible, sameVisibility: p.visible === n.visible, shift, ok: p.visible === n.visible && (!p.visible || shift <= MAX_SHIFT) };
      });
      const ok = px.ratio <= MAX_RATIO && px.nextHeight === px.protoHeight && critical.every((c) => c.ok);
      results.push({ snapshot: s.name, width, status: ok ? 'passed' : 'failed', ratioPercent: +(px.ratio * 100).toFixed(4), ...px, critical });
      expect(px.nextHeight, 'page height').toBe(px.protoHeight);
      expect(px.ratio, 'differing pixel ratio').toBeLessThanOrEqual(MAX_RATIO);
      for (const c of critical) expect(c, `critical UI ${c.sel}`).toMatchObject({ ok: true });
    });
  }
}
