import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { landingReady } from './helpers';

/*
 * DR-53 / AC-29: the scroll-revealed statement in #why must meet WCAG AA while its words are unlit
 * and once they are lit. Measured from computed styles (color, opacity, background, size, weight)
 * at the desktop and mobile breakpoints, with motion on so the unlit state exists.
 */
type Row = Record<string, string | number | boolean>;
const rows: Row[] = [];
test.afterAll(() => {
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync('test-results/contrast.json', JSON.stringify(rows, null, 2));
});

const measure = () => {
  const parse = (c: string) => (c.match(/[\d.]+/g) || []).map(Number);
  const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const bgOf = (el: Element | null): number[] => {
    for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0) return c.slice(0, 3); }
    return [255, 255, 255];
  };
  const out = (w: Element) => {
    const cs = getComputedStyle(w), fg = parse(cs.color), bg = bgOf(w.parentElement);
    let a = fg[3] ?? 1;
    for (let n: Element | null = w; n && n.id !== 'why'; n = n.parentElement) a *= Number(getComputedStyle(n).opacity);
    const eff = fg.slice(0, 3).map((v, i) => bg[i] + (v - bg[i]) * a);
    const L1 = lum(eff), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const px = parseFloat(cs.fontSize), weight = Number(cs.fontWeight);
    const large = px >= 24 || (weight >= 700 && px >= 18.66);
    return { color: cs.color, opacity: +a.toFixed(3), background: 'rgb(' + bg.join(', ') + ')', fontSize: px, fontWeight: weight, large, ratio: +ratio.toFixed(2), required: large ? 3 : 4.5 };
  };
  const unlit = document.querySelector('#say .w:not(.on)'), lit = document.querySelector('#say .w.on');
  return { unlit: unlit ? out(unlit) : null, lit: lit ? out(lit) : null };
};

for (const [label, width, height] of [['desktop 1440', 1440, 900], ['desktop 1280', 1280, 800], ['tablet 768', 768, 1024], ['mobile 390', 390, 844]] as const) {
  test(`#why statement contrast @ ${label}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto('/');
    await landingReady(page);
    // Unlit: the statement sits below the fold right after load.
    const before = await page.evaluate(measure);
    expect(before.unlit, 'an unlit word exists').not.toBeNull();
    // Lit: scroll the statement into view until every word is on.
    await page.locator('#why').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, window.innerHeight * 0.6));
    await page.waitForFunction(() => document.querySelectorAll('#say .w:not(.on)').length === 0, null, { timeout: 10_000 });
    await page.waitForTimeout(500);   // opacity transition (.35s) finishes
    const after = await page.evaluate(measure);
    for (const [state, m] of [['unlit', before.unlit], ['lit', after.lit]] as const) {
      rows.push({ viewport: label, state, ...m! });
      expect(m!.ratio, `${state} ratio`).toBeGreaterThanOrEqual(m!.required);
    }
    await ctx.close();
  });
}
