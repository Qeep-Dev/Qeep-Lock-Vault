import type { Page } from '@playwright/test';

/** Waits until the landing loader has finished and the runtime has started. */
export async function landingReady(page: Page) {
  await page.waitForFunction(() => document.documentElement.classList.contains('booted') && !document.getElementById('boot'), null, { timeout: 30_000 });
}

/** Waits for the demo vault shell to render its view. */
export async function appReady(page: Page, title: string) {
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('#viewTitle', { hasText: title }).waitFor();
}

export const SECTION_IDS = ['top', 'drip', 'roles', 'why', 'for', 'security', 'flow', 'tech', 'honest', 'roadmap', 'faq', 'outro'];
