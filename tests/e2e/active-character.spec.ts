import { test, expect, type Browser, type Page } from '@playwright/test';
import { accounts } from '../support/database.js';
import { execFileSync } from 'node:child_process';

function token(name: 'alice' | 'bob') {
  return [Buffer.from('{}').toString('base64url'), Buffer.from(JSON.stringify({ sub: accounts[name], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated', aud: 'authenticated' })).toString('base64url'), 'fixture-signature'].join('.');
}
async function client(browser: Browser, name: 'alice' | 'bob', map: string, initialName: string, realNative = false, region = 'Victoria Road') {
  const context = await browser.newContext();
  await context.routeWebSocket(/127\.0\.0\.1:8770/, (route) => {
    if (name !== 'alice' || !process.env.OVERLAY_TEST_BRIDGE_PORT) { route.close(); return; }
    const relay = new WebSocket('ws://127.0.0.1:' + process.env.OVERLAY_TEST_BRIDGE_PORT + '/v1/overlay');
    const pending: string[] = [];
    route.onMessage((data) => { if (relay.readyState === WebSocket.OPEN) relay.send(String(data)); else pending.push(String(data)); });
    relay.addEventListener('open', () => { for (const data of pending) relay.send(data); });
    relay.addEventListener('message', (message) => route.send(String(message.data)));
    route.onClose(() => relay.close());
  });
  let override: string | null = realNative ? null : initialName;
  let frame = 900_000_000;
  // These controlled protocol readings test identity state, not OCR accuracy.
  // TEST_NATIVE=1 forwards the actual helper until an explicit switch below.
  await context.routeWebSocket(/127\.0\.0\.1:8765\/v1\/stream/, (route) => {
    if (realNative) {
      const server = route.connectToServer();
      server.onMessage((data) => {
        const message = JSON.parse(String(data));
        if (override === null || message.reading?.roi !== 'character_name') route.send(data);
      });
    } else {
      route.send(JSON.stringify({ type: 'hello', protocol: 1, rois: ['map_name', 'character_name'] }));
      route.onMessage(() => {});
    }
    const timer = setInterval(() => {
      if (override === null) return;
      frame++;
      const reading = (roi: string, value: unknown) => ({ type: 'reading', snapshot: false, reading: { roi, value, confidence: .5, engine: 'winocr', ms: 1, frame_id: frame, captured_at: 9_000_000_000_000 + frame * 10000, published_at: 9_000_000_000_000 + frame * 10000 + 10000 } });
      if (!realNative) route.send(JSON.stringify(reading('map_name', { type: 'map', region, name: map })));
      route.send(JSON.stringify(reading('character_name', { type: 'text', text: override })));
    }, 120);
    route.onClose(() => clearInterval(timer));
  });
  await context.addInitScript(({ name, id, access_token }) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id, aud: 'authenticated', role: 'authenticated', email: name + '@example.test', app_metadata: { provider: 'google' }, user_metadata: { full_name: 'PRIVATE GOOGLE NAME ' + name }, created_at: new Date().toISOString() } }));
    localStorage.setItem('maple-map-auto-join', 'true');
    localStorage.setItem('maple-map-world', 'Windia');
    localStorage.setItem('maple-map-channel', '37');
  }, { name, id: accounts[name], access_token: token(name) });
  const page = await context.newPage();
  return { page, context, switchCharacter: (value: string) => { override = value; } };
}
const identityPanel = (page: Page) => page.getByRole('region', { name: 'Active character', exact: true });
async function confirm(page: Page, name: string) {
  await expect(identityPanel(page)).toContainText('Detected: ' + name);
  await identityPanel(page).getByRole('button', { name: 'Confirm character', exact: true }).click();
  await expect(identityPanel(page).getByRole('button', { name: 'Confirm character', exact: true })).toHaveCount(0);
  await expect(page.locator('.account-button')).toContainText(name);
}

test('confirmed OCR associations synchronize through real LiveKit; mute, volume and blocks survive character switching', async ({ browser, request }) => {
  test.skip(process.env.TEST_LIVEKIT !== '1', 'Requires local LiveKit server.');
  const native = process.env.TEST_NATIVE === '1' ? await (await request.get('http://127.0.0.1:8765/v1/readings')).json() : null;
  if(native){
    expect(native.character_name?.value?.type,'Real native helper must provide a current name; fixture fallback is not live verification.').toBe('text');
    expect(native.map_name?.value?.type,'Real native helper must provide a current map.').toBe('map');
  }
  const initialName = native?.character_name?.value?.text ?? 'ProudGay';
  const mapName = native?.map_name?.value?.name ?? 'Lith Harbor';
  const a = await client(browser, 'alice', mapName, initialName, !!native);
  const b = await client(browser, 'bob', mapName, 'MapleBob', false, native?.map_name?.value?.region ?? 'Victoria Road');
  try {
    for (const [c, character] of [[a, initialName], [b, 'MapleBob']] as const) {
      await c.page.goto('/');
      await expect(c.page.locator('.account-button')).not.toContainText('PRIVATE GOOGLE');
      await expect(c.page.getByLabel('Display name', { exact: true })).toHaveCount(0);
      await c.page.getByRole('button', { name: 'Connect MapleStory', exact: true }).click();
      await confirm(c.page, character);
      await c.page.getByRole('button',{name:'Join voice',exact:true}).click();
      await expect(c.page.getByText('Connected', { exact: true })).toBeVisible();
    }
    const remote = b.page.locator('.voice-people .person-row').filter({ hasText: initialName });
    await expect(remote).toHaveCount(1);
    await expect(remote).toContainText('Account: Player 11111111');
    await a.page.screenshot({ path: 'artifacts/character-associated-native.png', fullPage: true });
    if (process.env.OVERLAY_TEST_BRIDGE_PORT) execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/overlay-visual-check.ps1', '-Action', 'capture-window', '-Output', 'artifacts/character-associated-overlay.png'], { windowsHide: true });
    await a.page.getByRole('button', { name: 'Unmute mic', exact: true }).click();
    await expect.poll(() => b.page.locator('audio[data-voice-audio]').count()).toBe(1);
    const trackId = () => b.page.evaluate(() => (document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')!.srcObject as MediaStream).getAudioTracks()[0].id);
    const audioVolume = () => b.page.evaluate(() => document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')?.volume ?? -1);
    const audioTrack = await trackId();
    const slider = b.page.getByLabel('Volume for ' + initialName, { exact: true });
    await slider.focus();
    await slider.press('Home');
    for (let step = 0; step < 40; step++) await slider.press('ArrowRight');
    await expect.poll(audioVolume).toBeCloseTo(.32, 2);
    await b.page.getByLabel('Audio for ' + initialName, { exact: true }).click();
    await b.page.getByRole('button', { name: 'Mute locally', exact: true }).click();
    await expect.poll(audioVolume).toBe(0);
    // Controlled native-protocol switch, explicitly separate from the real
    // initial WGC reading. It is not a live game logout/login claim.
    a.switchCharacter('MasterPaint');
    await confirm(a.page, 'MasterPaint');
    await expect(b.page.locator('.voice-people .person-row').filter({ hasText: 'MasterPaint' })).toHaveCount(1);
    expect(await trackId()).toBe(audioTrack);
    expect(await audioVolume()).toBe(0);
    await b.page.getByRole('button', { name: 'Unmute locally', exact: true }).click();
    await expect.poll(audioVolume).toBeCloseTo(.32, 2);
    a.switchCharacter(initialName);
    await expect(a.page.locator('.account-button')).toContainText(initialName);
    await expect(identityPanel(a.page).getByRole('button', { name: 'Confirm character', exact: true })).toHaveCount(0);
    await expect(b.page.locator('.voice-people .person-row').filter({ hasText: initialName })).toHaveCount(1);
    expect(await trackId()).toBe(audioTrack);
    expect(await audioVolume()).toBeCloseTo(.32, 2);
    const joins = await a.page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/api/voice/join')).length);
    expect(joins).toBe(1);
    b.page.once('dialog',(dialog)=>dialog.accept());
    await b.page.getByRole('button', { name: 'Block account', exact: true }).click();
    await expect(b.page.getByText('Account blocked.', { exact: true })).toBeVisible();
    a.switchCharacter('MasterPaint');
    await expect(a.page.locator('.account-button')).toContainText('MasterPaint');
    await expect.poll(audioVolume).toBe(0);
    const response = await b.page.request.get('http://127.0.0.1:3002/api/state', { headers: { Authorization: 'Bearer ' + token('bob') } });
    expect((await response.json()).blocks.map((person: { id: string }) => person.id)).toContain(accounts.alice);
    await b.page.screenshot({ path: 'artifacts/character-associated-switched.png', fullPage: true });
    // Saved associations survive a new browser session; no confirmation prompt.
    const leave = a.page.waitForResponse((response) => response.url().endsWith('/api/voice/leave'));
    await a.page.getByRole('button', { name: 'Leave voice', exact: true }).click();
    await leave;
    await a.page.reload();
    await a.page.getByRole('button', { name: 'Connect MapleStory', exact: true }).click();
    await expect(a.page.locator('.account-button')).toContainText('MasterPaint');
    await expect(identityPanel(a.page).getByRole('button', { name: 'Confirm character', exact: true })).toHaveCount(0);
    await expect(a.page.getByText('Connected',{exact:true})).toHaveCount(0);
    await a.page.getByRole('button',{name:'Join voice',exact:true}).click();
    await expect(a.page.getByText('Connected',{exact:true})).toBeVisible();
    const longName = 'W'.repeat(24);
    b.switchCharacter(longName);
    await confirm(b.page, longName);
    await expect(a.page.locator('.voice-people .person-row').filter({ hasText: longName })).toHaveCount(1);
    if (process.env.OVERLAY_TEST_BRIDGE_PORT) execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/overlay-visual-check.ps1', '-Action', 'capture-window', '-Output', 'artifacts/character-associated-overlay-long.png'], { windowsHide: true });
    b.switchCharacter(initialName);
    await expect(identityPanel(b.page)).toContainText('Another Maple Voice account has associated this name and World.');
    await confirm(b.page, initialName);
    await expect(identityPanel(b.page)).toContainText('Another Maple Voice account has associated this name and World.');
    await expect(a.page.locator('.account-button')).toContainText('MasterPaint');
  } finally { await a.context.close(); await b.context.close(); }
});
