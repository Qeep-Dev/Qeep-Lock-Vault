import { expect, test } from '@playwright/test';

/* Content-Security-Policy (AC-44, src/config/csp.ts). */
const scriptSrc = (csp: string) => csp.split('; ').find((d) => d.startsWith('script-src ')) ?? '';

for (const path of ['/', '/how-it-works', '/demo/overview', '/app', '/app/states', '/offline', '/no-such-page', '/app/no-such-page']) {
  test(`${path} sends the policy and runs without a violation`, async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
    });
    const res = await page.goto(path);
    await page.waitForLoadState('networkidle');
    const csp = res!.headers()['content-security-policy'];
    expect(csp).toContain("frame-ancestors 'none'");
    expect(scriptSrc(csp)).not.toMatch(/https?:|\*/); // scripts come from this origin only
    if (path.startsWith('/app')) expect(scriptSrc(csp)).not.toContain('unsafe-inline');
    expect(violations).toEqual([]);
  });
}

test('/app uses a new nonce per request and refuses an injected inline script', async ({ page, request }) => {
  const nonce = async () => scriptSrc((await request.get('/app')).headers()['content-security-policy']).match(/'nonce-([^']+)'/)![1];
  expect(await nonce()).not.toBe(await nonce());
  await page.goto('/app');
  const ran = await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__injected = true';
    document.body.append(s);
    return '__injected' in window;
  });
  expect(ran).toBe(false);
});
