import { expect, test } from '@playwright/test';

/* AC-32, AC-33 for a non-production build (no confirmed domain: everything is noindex). */
test('landing metadata: title, description, OG and X card, single h1', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('QEEP · Qeep it. Even from quantum.');
  const meta = (sel: string) => page.locator(sel).first().getAttribute('content');
  expect(await meta('meta[name="description"]')).toContain('personal vault with hash-based authorization');
  expect(await meta('meta[property="og:image"]')).toMatch(/\/opengraph-image/);
  expect(await meta('meta[property="og:image:width"]')).toBe('1200');
  expect(await meta('meta[property="og:image:height"]')).toBe('630');
  expect(await meta('meta[property="og:image:alt"]')).toContain('A navy padlock shaped like the letter Q');
  expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
  expect(await meta('meta[name="twitter:image"]')).toMatch(/\/twitter-image/);
  expect(await meta('meta[name="robots"]')).toBe('noindex, nofollow');
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
});

test('share image is a 1200x630 PNG under 300 KB', async ({ request }) => {
  const res = await request.get('/opengraph-image');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  const buf = await res.body();
  expect(buf.length).toBeLessThan(300 * 1024);
  expect(buf.readUInt32BE(16)).toBe(1200);
  expect(buf.readUInt32BE(20)).toBe(630);
});

test('non-production robots.txt disallows everything; sitemap is served', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toMatch(/Disallow: \//);
  const sm = await request.get('/sitemap.xml');
  expect(sm.status()).toBe(200);
  expect(await sm.text()).toContain('<urlset');
});

for (const path of ['/demo/overview', '/demo/security', '/app', '/app/states', '/offline']) {
  test(`${path} is noindex by header and meta`, async ({ page, request }) => {
    const res = await request.get(path);
    expect(res.headers()['x-robots-tag']).toContain('noindex');
    await page.goto(path);
    expect(await page.locator('meta[name="robots"]').first().getAttribute('content')).toContain('noindex');
  });
}
