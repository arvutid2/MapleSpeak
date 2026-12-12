import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';

test('outdated API produces an actionable restart message instead of Not found', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ json: { ok: true, configured: true } }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('background service needs restarting');
  await expect(page.getByRole('alert')).toContainText('npm run dev');
  await expect(page.getByRole('alert')).not.toContainText('Not found.');
});

test('real local website restores the X-closed native overlay by mouse without login', async ({ page }) => {
  test.skip(process.env.TEST_DESKTOP_OVERLAY !== '1' || process.platform !== 'win32', 'Requires running local Windows app and native overlay.');
  // Leave the actual user's overlay state bridge alone; only the real local
  // restore API is exercised. Native OCR remains a read-only subscription.
  await page.routeWebSocket(/127\.0\.0\.1:8770/, (route) => route.close());
  await page.goto('http://127.0.0.1:5173/');
  await expect(page.getByRole('button', { name: 'Open overlay', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Connect MapleStory', exact: true }).click();
  await expect(page.locator('.detected-location.is-confirmed h3')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/overlay-visual-check.ps1', '-Action', 'close-with-x'], { windowsHide: true });
  const opened = page.waitForResponse((response) => response.url().endsWith('/api/overlay/open'));
  await page.getByRole('button', { name: 'Open overlay', exact: true }).click();
  expect((await opened).status()).toBe(200);
  await expect(page.getByText('Overlay opened.', { exact: true })).toBeVisible();
  execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/overlay-visual-check.ps1', '-Action', 'capture-window', '-Output', 'artifacts/overlay-restored-from-website.png'], { windowsHide: true });
  await page.screenshot({ path: 'artifacts/overlay-open-browser.png', fullPage: true });
});
