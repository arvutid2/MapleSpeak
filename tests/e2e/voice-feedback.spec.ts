import { test, expect } from '@playwright/test';
import { accounts } from '../support/database';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

test('voice feedback: no map history, transient notice, shared joining, explicit audio states', async ({ browser }) => {
  test.skip(process.env.TEST_LIVEKIT !== '1', 'Requires the local LiveKit test server');
  const context = await browser.newContext({ permissions: ['microphone'] });
  const id = accounts.alice;
  const access_token = [Buffer.from('{}').toString('base64url'), Buffer.from(JSON.stringify({ sub: id, exp: Math.floor(Date.now()/1000)+3600, role: 'authenticated', aud: 'authenticated' })).toString('base64url'), 'fixture-signature'].join('.');
  await context.addInitScript(({ id, access_token }) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now()/1000)+3600, user: { id, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: {}, created_at: new Date().toISOString() } }));
    localStorage.setItem('maple-map-world', 'Windia'); localStorage.setItem('maple-map-channel', '37');
  }, { id, access_token });
  const states: any[] = [];
  await context.routeWebSocket(/127\.0\.0\.1:8770/, (socket) => socket.onMessage((data) => {
    const message = JSON.parse(String(data)); if (message.type === 'state') states.push(message.payload);
  }));
  const page = await context.newPage();
  try {
    for (const mapName of ['Excavation Site II', 'Excavation Site III']) {
      const r = await page.request.post('http://127.0.0.1:3002/api/map-room', { headers: { Authorization: `Bearer ${access_token}` }, data: { world: 'Windia', channel: 37, region: 'Victoria Road', mapName } });
      expect(r.ok(), await r.text()).toBe(true);
    }
    await page.goto('/');
    await expect(page.locator('.account-button')).toBeVisible();
    await expect(page.locator('.room-list')).toHaveCount(0);
    await page.route('**/api/overlay/open', (r) => r.fulfill({ json: { opened: true } }));
    await page.getByRole('button', { name: 'Open overlay', exact: true }).click();
    await expect(page.getByText('Overlay opened.', { exact: true })).toBeVisible();
    await expect(page.getByText('Overlay opened.', { exact: true })).toHaveCount(0, { timeout: 6000 });
    await page.locator('.detection-settings summary').first().click();
    await page.getByRole('button', { name: 'Enter a map manually', exact: true }).click();
    await page.getByLabel('Map name', { exact: true }).fill('Excavation Site II');
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    // Controlled token delay tests feedback, not media latency. The returned
    // token and subsequent RTC connection still use the real local server.
    await page.route('**/api/voice/join', async (route) => {
      const response = await route.fetch(); await new Promise((ok) => setTimeout(ok, 800));
      await route.fulfill({ response });
    });
    await page.getByRole('button', { name: 'Join voice', exact: true }).click();
    await expect.poll(() => states.some((s) => s.voiceTransitioning && s.voiceStatus === 'connecting')).toBe(true);
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    const mic = page.getByRole('button', { name: 'Unmute mic', exact: true });
    await expect(mic).toHaveText('Mic muted'); await expect(mic).toHaveClass(/is-muted/);
    await page.screenshot({ path: 'artifacts/voice-feedback-muted.png', fullPage: true });
    await mic.click();
    await expect(page.getByRole('button', { name: 'Mute mic', exact: true })).toHaveText('Mic unmuted');
    await expect(page.getByRole('button', { name: 'Mute mic', exact: true })).toHaveClass(/is-unmuted/);
    await page.getByRole('button', { name: 'Deafen', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undeafen', exact: true })).toHaveText('Sound muted');
    await expect(page.getByRole('button', { name: 'Undeafen', exact: true })).toHaveClass(/is-muted/);
    await page.getByRole('button', { name: 'Undeafen', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Deafen', exact: true })).toHaveClass(/is-unmuted/);
    await page.screenshot({ path: 'artifacts/voice-feedback-unmuted.png', fullPage: true });
    await page.getByRole('button', { name: 'Leave voice', exact: true }).click();
    await expect(page.getByText('Connected', { exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});

test('real hidden MapleStory capture keeps Map Voice connected for twenty seconds', async () => {
  test.skip(process.env.TEST_LIVEKIT !== '1' || process.env.TEST_BACKGROUND_CAPTURE !== '1', 'Requires actual MapleStory and local RTC');
  test.setTimeout(60000);
  const result = await promisify(execFile)(process.execPath, ['scripts/verify-background-capture.mjs'], {
    cwd: process.cwd(), windowsHide: true,
    env: { ...process.env, BACKGROUND_TEST_VOICE: '1', BACKGROUND_APP_URL: 'http://127.0.0.1:5174/', BACKGROUND_REPORT: 'voice', BACKGROUND_FORCE_FALLBACK: '0' },
  });
  console.log(result.stdout);
});
