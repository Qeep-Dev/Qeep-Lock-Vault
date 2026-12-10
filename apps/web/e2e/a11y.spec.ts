import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { appReady, landingReady } from './helpers';
import fs from 'node:fs';

/* AC-29: no serious or critical axe violations on any Phase 1 route. */
const ROUTES: [string, (p: import('@playwright/test').Page) => Promise<void>][] = [
  ['/', landingReady],
  ['/how-it-works', async () => {}],
  ['/app', async () => {}],
  ['/app/states', async () => {}],
  ['/offline', async () => {}],
  ['/demo/overview', (p) => appReady(p, 'Overview')],
  ['/demo/deposit', (p) => appReady(p, 'Deposit')],
  ['/demo/withdrawals', (p) => appReady(p, 'Withdrawals')],
  ['/demo/security', (p) => appReady(p, 'Security')],
  ['/demo/setup', (p) => appReady(p, 'Create demo vault')],
];

const summary: Record<string, unknown> = {};
test.afterAll(() => {
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync('test-results/axe-summary.json', JSON.stringify(summary, null, 2));
});

for (const [path, ready] of ROUTES) {
  test(`axe ${path}`, async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(path);
    await ready(page);
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    summary[path] = res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
    expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    await ctx.close();
  });
}
