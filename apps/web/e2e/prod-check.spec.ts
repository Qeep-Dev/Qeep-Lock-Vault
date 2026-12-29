import { expect, test } from '@playwright/test';

/*
 * Production indexing configuration (AC-32, AC-33), run against a build made with
 * NEXT_PUBLIC_ALLOW_INDEXING=true and an example HTTPS origin. The real domain is pending (DR-48).
 */
const ORIGIN = process.env.PROD_ORIGIN || 'https://qeep.example';

test('landing is indexable with a canonical URL and absolute share image', async ({ page }) => {
  await page.goto('/');
  expect(await page.locator('meta[name="robots"]').first().getAttribute('content')).toBe('index, follow');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', ORIGIN);
  expect(await page.locator('meta[property="og:image"]').first().getAttribute('content')).toMatch(new RegExp('^' + ORIGIN + '/opengraph-image'));
});

test('how-it-works is indexable with its own canonical', async ({ page }) => {
  await page.goto('/how-it-works');
  // A page's own openGraph must keep the share image of the layout.
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute('content', ORIGIN + '/opengraph-image');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', ORIGIN + '/how-it-works');
  await expect(page.locator('h1')).toHaveCount(1);
});

test('robots.txt allows the public pages and points at the sitemap; sitemap lists only them', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Allow: /$');
  expect(robots).toContain('Disallow: /demo');
  expect(robots).toContain('Disallow: /app');
  expect(robots).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  const sm = await (await request.get('/sitemap.xml')).text();
  expect(sm).toContain(`<loc>${ORIGIN}/</loc>`);
  expect(sm).toContain(`<loc>${ORIGIN}/how-it-works</loc>`);
  expect(sm).not.toContain('/demo');
  expect(sm).not.toContain('/app');
});

test('landing has no X-Robots-Tag; demo and app keep noindex', async ({ request }) => {
  expect((await request.get('/')).headers()['x-robots-tag']).toBeUndefined();
  expect((await request.get('/demo/overview')).headers()['x-robots-tag']).toContain('noindex');
  expect((await request.get('/app')).headers()['x-robots-tag']).toContain('noindex');
});
