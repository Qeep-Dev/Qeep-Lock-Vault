import { expect, test } from '@playwright/test';
import { SECTION_IDS, landingReady } from './helpers';

test.describe('landing without JavaScript (AC-34)', () => {
  test.use({ javaScriptEnabled: false });

  test('primary content, initial demo state, and heading tree are in the server HTML', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(/Qeep it\.\s+Even from\s+quantum\./);
    const ids = await page.locator('#site section[id]').evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual(SECTION_IDS);
    await expect(page.locator('#heroCard')).toContainText('Withdrawal pending');
    await expect(page.locator('#heroCard')).toContainText('Preview');
    await expect(page.locator('#dripPanel')).toContainText('Not requested');
    await expect(page.locator('#previewFrame')).toContainText('2.40 ETH');
    await expect(page.locator('#faq summary')).toHaveCount(3);
    await expect(page.locator('.site-footer')).toContainText('Built on Robinhood Chain. QEEP is not affiliated with Robinhood.');
    await expect(page.locator('.band .sr-only')).toHaveText('Qeep your stocks. Don’t just hold. Qeep. Time is your firewall.');
    // Heading levels never skip (outside the inert walkthrough example screen).
    const levels = await page.locator('#site').evaluate((root) =>
      Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6')).filter((h) => !h.closest('[inert]')).map((h) => Number(h.tagName[1])));
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
  });
});

test.describe('landing with JavaScript', () => {
  test('CTAs point at the demo and the app entry per DR-11 (Demo environment)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#launchApp')).toHaveAttribute('href', '/demo/overview');
    await expect(page.locator('.hero__cta a')).toHaveAttribute('href', '/demo/overview');
    await expect(page.locator('#outro a.btn--amber')).toHaveAttribute('href', '/demo/overview');
    await expect(page.locator('footer nav[aria-label="Demo vault"] a')).toHaveCount(5);
  });

  test('hero text and Launch App are usable while the loader and 3D scene start', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toBeAttached();
    await landingReady(page);
    await expect(page.locator('#launchApp')).toBeVisible();
  });

  test('withdrawal demo: request, cancel, request again, execute after the Drip', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await landingReady(page);
    await page.locator('#dp-start').click();
    await expect(page.locator('#dripPanel .tag')).toHaveText('Pending');
    await expect(page.locator('#islandLive')).toHaveClass(/is-on/);
    await page.locator('#dp-cancel').click();
    await expect(page.locator('#dripPanel')).toContainText('Withdrawal cancelled. Your 0.50 ETH stays in the vault.');
    await page.locator('#dp-again').click();
    await expect(page.locator('#dripPanel .tag')).toHaveText('Pending');
    await page.clock.fastForward('00:31');
    await expect(page.locator('#dripPanel')).toContainText('Ready to execute');
    await page.locator('#dp-exec').click();
    await expect(page.locator('#dripPanel')).toContainText('Executed. 0.50 ETH sent to 0x7a3F…c21E.');
    await expect(page.locator('#dripPanel .panel__bal b')).toHaveText('1.90 ETH');
  });

  test('without WebGL the SVG mascot stays and the demo still works', async ({ page }) => {
    await page.addInitScript(() => {
      // @ts-expect-error simulate a browser without WebGL2
      delete window.WebGL2RenderingContext;
    });
    await page.goto('/');
    await landingReady(page);
    await expect(page.locator('body')).toHaveAttribute('data-three', 'unsupported');
    await expect(page.locator('#mascotSvg')).toBeVisible();
    await expect(page.locator('#heroCard')).toHaveAttribute('data-slab', 'css');
    await page.locator('#hc-start').click();
    await expect(page.locator('#dripPanel .tag')).toHaveText('Pending');
  });

  test('reduced motion: no pinning, everything shown, loader short', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto('/');
    await landingReady(page);
    expect(await page.locator('#portalZ').evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
    await expect(page.locator('#roles h2')).toHaveCSS('opacity', '1');
    await expect(page.locator('#say .w.on').first()).toBeAttached();
    await ctx.close();
  });

  test('walkthrough tabs follow the keyboard (roving tabindex)', async ({ page }) => {
    await page.goto('/');
    await landingReady(page);
    await page.locator('#wtab-setup').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#wtab-deposit')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#wtab-deposit')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.locator('#wtab-spill')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#walkLink')).toHaveAttribute('href', '/demo/security');
  });

  test('Pause motion toggles and is announced', async ({ page }) => {
    await page.goto('/');
    await landingReady(page);
    await page.locator('#motionToggle').click();
    await expect(page.locator('body')).toHaveAttribute('data-motion', 'paused');
    await expect(page.locator('#motionToggle')).toHaveText('Resume motion');
    await expect(page.locator('#live')).toHaveText('Motion paused.');
  });

  test('old prototype links (/#app/<view>) open the demo route', async ({ page }) => {
    await page.goto('/#app/withdrawals');
    await expect(page).toHaveURL(/\/demo\/withdrawals$/);
    await expect(page.locator('#viewTitle')).toHaveText('Withdrawals');
  });

  test('back to website returns to the landing in the same document', async ({ page }) => {
    await page.goto('/');
    await landingReady(page);
    await page.locator('#heroCta').click();
    await page.locator('#launchApp').click();
    await expect(page).toHaveURL(/\/demo\/overview$/);
    await expect(page.locator('#vaultChip')).toContainText('1 open withdrawal');
    await page.locator('.side a.sidelink[href="/"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#site')).toBeVisible();
    await expect(page.locator('#dripPanel .tag')).toHaveText(/Pending|Ready to execute/);
  });
});
